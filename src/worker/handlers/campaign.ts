import type { Redis } from "ioredis";
import { sql } from "kysely";
import { SHARED_PLATFORMS } from "@/domain/companies/normalise";
import { assessCandidate } from "@/domain/discovery/relevance";
import { ProviderError } from "@/domain/providers/errors";
import { withSystem, type Tx } from "@/server/db/client";
import { log } from "@/server/log";
import { getProvider } from "@/server/providers/discovery/registry";
import type { DiscoveryItem } from "@/server/providers/discovery/types";
import { takeRateSlot } from "@/server/queue/redis";
import { BUDGET_STOPS, reserveUsage, settleUsage, suspendProvider } from "@/server/repositories/usage";
import { createResearchRun, unlessRefused } from "@/server/services/research";
import { acceptResult, campaignRunConfigSchema } from "@/server/services/runs";
import type { JobHandler } from "../runner";
import { finishRun, loadRun } from "./run-state";

type Run = Awaited<ReturnType<typeof loadRun>>;

async function foundSoFar(tx: Tx, run: Run): Promise<number> {
  const { count } = await tx.selectFrom("discovery_results").select((eb) => eb.fn.countAll<number>().as("count"))
    .where("organisation_id", "=", run.organisation_id).where("run_id", "=", run.id)
    .where("decision", "in", ["accepted", "needs_review"]).executeTakeFirstOrThrow();
  return count;
}

/** Stores and ingests one page of results. Runs in the same transaction that settles the cost. */
async function storeResults(tx: Tx, run: Run, queryId: string, items: DiscoveryItem[], excludedDomains: string[]): Promise<void> {
  const config = campaignRunConfigSchema.parse(run.config);
  const organisationId = run.organisation_id;
  let found = await foundSoFar(tx, run);
  const research = await tx.selectFrom("organisations").select(["research_auto", "research_auto_min_relevance"]).where("id", "=", organisationId).executeTakeFirstOrThrow();
  const autoFrom = research.research_auto ? research.research_auto_min_relevance : null;
  const { last } = await tx.selectFrom("discovery_results").select(sql<number>`coalesce(max(position), -1)`.as("last"))
    .where("organisation_id", "=", organisationId).where("run_id", "=", run.id).executeTakeFirstOrThrow();
  let position = last;
  for (const item of items) {
    if (found >= config.maxResults) break;
    const assessment = assessCandidate(
      { title: item.title, url: item.url, snippet: item.snippet, providerScore: item.score },
      { keywords: config.keywords, excludedKeywords: config.excludedKeywords, emirates: config.emirates, excludedDomains },
    );
    const domain = assessment.link?.domain ?? null;
    let { decision } = assessment;
    const reasons = [...assessment.reasons];
    if (domain && decision !== "rejected") {
      const earlier = await tx.selectFrom("discovery_results").select("id")
        .where("organisation_id", "=", organisationId).where("domain", "=", domain).where("decision", "=", "rejected").where("decided_by", "is not", null)
        .limit(1).executeTakeFirst();
      if (earlier) {
        decision = "rejected";
        reasons.unshift("A colleague rejected this website before");
      }
    }
    const row = await tx.insertInto("discovery_results").values({
      organisation_id: organisationId, run_id: run.id, query_id: queryId, position: position + 1,
      title: item.title || null, url: assessment.link?.url ?? item.url.slice(0, 2048), domain, snippet: item.snippet || null,
      provider_score: item.score, relevance_score: assessment.score, reasons, decision: decision === "accepted" ? "pending" : decision,
    })
      // The same website often answers several queries. The first hit is kept,
      // unless a later one is a better page, such as the home page after a blog post.
      .onConflict((c) => c.columns(["run_id", "domain"]).where("domain", "is not", null).where("query_id", "is not", null).doUpdateSet((eb) => ({
        query_id: eb.ref("excluded.query_id"), title: eb.ref("excluded.title"), url: eb.ref("excluded.url"), snippet: eb.ref("excluded.snippet"),
        provider_score: eb.ref("excluded.provider_score"), relevance_score: eb.ref("excluded.relevance_score"), reasons: eb.ref("excluded.reasons"), decision: eb.ref("excluded.decision"),
      })).where((eb) => eb.and([
        eb("discovery_results.decided_by", "is", null),
        eb.or([
          eb.and([eb("discovery_results.decision", "=", "rejected"), eb("excluded.decision", "in", ["pending", "needs_review"])]),
          eb.and([eb("discovery_results.decision", "=", "needs_review"), eb("excluded.decision", "=", "pending")]),
        ]),
      ])))
      .returningAll().executeTakeFirst();
    if (!row) continue;
    position = Math.max(position, row.position);
    if (decision === "accepted") {
      const { companyId, isNew } = await acceptResult(tx, { organisationId, actorId: null, canAssign: true }, run, row);
      // Costs money, so it is off until an administrator allows it. The sweep dispatches the job.
      if (autoFrom !== null && isNew && (row.relevance_score ?? 0) >= autoFrom) {
        const outcome = await unlessRefused(tx, () => createResearchRun(tx, { organisationId, companyId, requestedBy: null, trigger: "automatic", force: false }));
        if ("refused" in outcome) log.warn("Automatic research was skipped", { runId: run.id, companyId, reason: outcome.refused });
      }
    }
    if (decision !== "rejected") found = await foundSoFar(tx, run);
  }
}

export function campaignHandler(redis: Redis): JobHandler {
  return {
    async run({ job, signal, progress, sleep }) {
      const organisationId = job.organisation_id;
      const run = await loadRun(job);
      if (!run.provider || !run.campaign_id) throw new Error("Campaign run has no provider");
      const provider = getProvider(run.provider);
      const config = campaignRunConfigSchema.parse(run.config);
      const { excludedDomains, perMinute } = await withSystem(async (tx) => {
        const org = await tx.selectFrom("organisations").select("excluded_domains").where("id", "=", organisationId).executeTakeFirstOrThrow();
        const limits = await tx.selectFrom("provider_configurations").select("requests_per_minute")
          .where("organisation_id", "=", organisationId).where("provider", "=", provider.id).executeTakeFirst();
        return { excludedDomains: [...org.excluded_domains, ...SHARED_PLATFORMS], perMinute: limits?.requests_per_minute ?? 1 };
      });
      const queries = await withSystem((tx) => tx.selectFrom("discovery_run_queries").selectAll()
        .where("organisation_id", "=", organisationId).where("run_id", "=", run.id).orderBy("position").execute());
      const credits = provider.estimateCredits(config.depth);
      let finished = queries.filter((q) => q.status !== "pending").length;
      let stopReason: string | null = null;

      for (const query of queries.filter((q) => q.status === "pending")) {
        signal.throwIfAborted();
        if ((await withSystem((tx) => foundSoFar(tx, run))) >= config.maxResults) {
          stopReason = "max_results";
          break;
        }
        for (let wait = await takeRateSlot(redis, provider.id, perMinute); wait > 0; wait = await takeRateSlot(redis, provider.id, perMinute)) await sleep(wait);

        const reservation = await withSystem((tx) => reserveUsage(tx, {
          organisationId, provider: provider.id, operation: `${provider.operation}:${config.depth}`, credits, campaignId: run.campaign_id, runId: run.id, jobId: job.id,
        }));
        if (!reservation.ok) {
          stopReason = reservation.reason;
          break;
        }
        const startedAt = performance.now();
        const elapsed = () => Math.round(performance.now() - startedAt);
        try {
          const response = await provider.search(
            { query: query.query, language: query.language, depth: config.depth, maxResults: provider.maxResultsPerRequest, excludedDomains }, signal);
          await withSystem(async (tx) => {
            await settleUsage(tx, organisationId, reservation.usageId, {
              status: "settled", actualCredits: response.actualCredits, httpStatus: response.httpStatus, requestId: response.requestId, durationMs: elapsed(),
            });
            await storeResults(tx, run, query.id, response.items, excludedDomains);
            await tx.updateTable("discovery_run_queries")
              .set({ status: "done", result_count: response.items.length, credits: response.actualCredits ?? credits, completed_at: new Date(), error_code: null, error_message: null })
              .where("organisation_id", "=", organisationId).where("id", "=", query.id).execute();
          });
        } catch (error) {
          if (!(error instanceof ProviderError)) {
            // Aborted or failed after the request left. Keep the estimate, since it may have been charged.
            await withSystem((tx) => tx.updateTable("provider_usage").set({ status: "settled", error_code: signal.aborted ? "aborted" : "internal", duration_ms: elapsed(), settled_at: new Date() })
              .where("organisation_id", "=", organisationId).where("id", "=", reservation.usageId).where("status", "=", "reserved").execute());
            throw error;
          }
          const answered = error.details.httpStatus !== undefined && error.details.httpStatus >= 400;
          await withSystem(async (tx) => {
            await settleUsage(tx, organisationId, reservation.usageId, {
              // An error status is not charged. A timeout might be, so its estimate stands.
              status: answered ? "released" : "settled", httpStatus: error.details.httpStatus, errorCode: error.kind, durationMs: elapsed(),
            });
            if (error.kind === "auth" || error.kind === "quota") await suspendProvider(tx, organisationId, provider.id, error.message);
            if (error.kind === "invalid" || error.retryable) {
              await tx.updateTable("discovery_run_queries")
                .set({ status: error.kind === "invalid" ? "failed" : "pending", error_code: error.kind, error_message: error.message })
                .where("organisation_id", "=", organisationId).where("id", "=", query.id).execute();
            }
          });
          if (error.kind !== "invalid") throw error;
          log.warn("Provider rejected a query", { runId: run.id, queryId: query.id, httpStatus: error.details.httpStatus });
        }
        finished++;
        await progress(finished, queries.length);
      }
      return finishRun(run, { stopReason, message: stopReason && stopReason in BUDGET_STOPS ? BUDGET_STOPS[stopReason as keyof typeof BUDGET_STOPS] : null });
    },

    async abandon(job, outcome, message) {
      await finishRun(await loadRun(job, { reopen: false }), { stopReason: outcome, message });
    },
  };
}
