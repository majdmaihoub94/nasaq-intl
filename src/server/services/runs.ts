import { createHash } from "node:crypto";
import { sql, type Selectable } from "kysely";
import { z } from "zod";
import { planQueries, type QueryPlan, type SearchDepth } from "@/domain/discovery/plan";
import { importFieldsSchema } from "@/domain/discovery/csv";
import { nameFromTitle } from "@/domain/discovery/relevance";
import { findEmirates, type Emirate } from "@/domain/geography";
import { authorise, can, type Actor } from "@/server/auth/permissions";
import { withUser, type Tx } from "@/server/db/client";
import type { DiscoveryResults, ResultDecision, RunKind } from "@/server/db/types";
import { AppError, isUniqueViolation, notFound } from "@/server/errors";
import { getProvider } from "@/server/providers/discovery/registry";
import { dispatch } from "@/server/queue/dispatch";
import { isJobType } from "@/server/queue/definitions";
import { audit } from "@/server/repositories/audit";
import { insertJob, type QueuedJob } from "@/server/repositories/jobs";
import { ingestCompany, type CompanyCandidate, type Provenance } from "./ingestion";

const REPEAT_WINDOW_DAYS = 7;

/** Settings frozen when a run starts. */
export const campaignRunConfigSchema = z.object({
  keywords: z.array(z.string()),
  excludedKeywords: z.array(z.string()),
  emirates: z.array(z.enum(["dubai", "abu_dhabi", "sharjah", "ajman", "ras_al_khaimah", "fujairah", "umm_al_quwain"])),
  depth: z.enum(["basic", "advanced"]),
  maxResults: z.number().int(),
  totalCombinations: z.number().int(),
  assignedTo: z.string().nullable(),
});
export const importRunConfigSchema = z.object({
  licenceNote: z.string().nullable(),
  exportAllowed: z.boolean(),
  issuer: z.string().nullable(),
  fileName: z.string().nullable(),
});

export async function loadKeywords(tx: Tx, organisationId: string, segmentId: string) {
  const rows = await tx.selectFrom("segment_keywords").select(["kind", "language", "keyword"])
    .where("organisation_id", "=", organisationId).where("segment_id", "=", segmentId).orderBy("created_at").orderBy("id").execute();
  const pick = (kind: "include" | "exclude", language: "en" | "ar") => rows.filter((r) => r.kind === kind && r.language === language).map((r) => r.keyword);
  return { en: pick("include", "en"), ar: pick("include", "ar"), excluded: [...pick("exclude", "en"), ...pick("exclude", "ar")] };
}

const ARABIC = /[؀-ۿ]/;

export function buildPlan(
  campaign: { languages: ("en" | "ar")[]; emirates: Emirate[]; city: string | null; district: string | null; extra_keywords: string[]; max_queries: number },
  segment: { en: string[]; ar: string[] },
  offset: number,
): QueryPlan & { keywords: string[] } {
  // Campaign keywords come first because someone chose them for this search.
  const keywords = {
    en: [...campaign.extra_keywords.filter((k) => !ARABIC.test(k)), ...segment.en],
    ar: [...campaign.extra_keywords.filter((k) => ARABIC.test(k)), ...segment.ar],
  };
  const plan = planQueries({ keywords, languages: campaign.languages, emirates: campaign.emirates, city: campaign.city, district: campaign.district, maxQueries: campaign.max_queries, offset });
  return { ...plan, keywords: [...keywords.en, ...keywords.ar] };
}

/** Creates a run, its queries and its job in the caller's transaction. Dispatch after commit. */
export async function createCampaignRun(
  tx: Tx,
  input: { organisationId: string; campaignId: string; requestedBy: string | null; trigger: "manual" | "scheduled"; force: boolean },
): Promise<{ runId: string; job: QueuedJob }> {
  const { organisationId } = input;
  const campaign = await tx.selectFrom("discovery_campaigns").selectAll()
    .where("organisation_id", "=", organisationId).where("id", "=", input.campaignId).executeTakeFirst();
  if (!campaign) throw notFound("The campaign");
  if (campaign.status !== "active") throw new AppError("conflict", "Resume the campaign before running it.");
  const provider = getProvider(campaign.provider);
  const problem = provider.configurationProblem();
  if (problem) throw new AppError("unavailable", `Search is not configured. ${problem}`);

  const keywords = await loadKeywords(tx, organisationId, campaign.segment_id);
  const { done } = await tx.selectFrom("discovery_run_queries as q").innerJoin("discovery_runs as r", "r.id", "q.run_id")
    .select((eb) => eb.fn.countAll<number>().as("done"))
    .where("r.organisation_id", "=", organisationId).where("r.campaign_id", "=", campaign.id).where("q.status", "=", "done")
    .executeTakeFirstOrThrow();
  const plan = buildPlan(campaign, keywords, done);
  if (!plan.queries.length) throw new AppError("invalid", "There are no keywords in the selected languages. Add some to the segment or the campaign.");

  const fingerprint = createHash("sha256").update(JSON.stringify({
    provider: campaign.provider, depth: campaign.research_depth, queries: plan.queries.map((q) => q.query).sort(),
  })).digest("hex");
  if (!input.force) {
    const repeat = await tx.selectFrom("discovery_runs").select(["id", "finished_at"])
      .where("organisation_id", "=", organisationId).where("fingerprint", "=", fingerprint).where("status", "=", "completed")
      .where("finished_at", ">", sql<Date>`now() - make_interval(days => ${REPEAT_WINDOW_DAYS})`)
      .limit(1).executeTakeFirst();
    if (repeat) throw new AppError("confirm", `The same searches finished within the last ${REPEAT_WINDOW_DAYS} days. Running them again will use credits and is unlikely to find much that is new.`);
  }

  const depth: SearchDepth = campaign.research_depth;
  const config: z.infer<typeof campaignRunConfigSchema> = {
    keywords: plan.keywords, excludedKeywords: [...campaign.excluded_keywords, ...keywords.excluded], emirates: campaign.emirates,
    depth, maxResults: campaign.max_results, totalCombinations: plan.totalCombinations, assignedTo: campaign.assigned_to,
  };
  try {
    const run = await tx.insertInto("discovery_runs").values({
      organisation_id: organisationId, campaign_id: campaign.id, segment_id: campaign.segment_id, kind: "campaign",
      provider: campaign.provider, trigger: input.trigger, fingerprint, config: JSON.stringify(config),
      estimated_credits: plan.queries.length * provider.estimateCredits(depth), requested_by: input.requestedBy,
    }).returning("id").executeTakeFirstOrThrow();
    await tx.insertInto("discovery_run_queries").values(plan.queries.map((q, position) => ({
      organisation_id: organisationId, run_id: run.id, position, query: q.query, language: q.language,
    }))).execute();
    const job = await insertJob(tx, {
      organisationId, type: "discovery.campaign", runId: run.id, idempotencyKey: run.id, createdBy: input.requestedBy, progressTotal: plan.queries.length,
    });
    return { runId: run.id, job };
  } catch (error) {
    if (isUniqueViolation(error, "discovery_runs_one_active_key")) throw new AppError("conflict", "This campaign is already running.");
    throw error;
  }
}

export async function markDispatched(actor: Actor, job: QueuedJob) {
  if (await dispatch(job)) {
    await withUser(actor, (tx) => tx.updateTable("background_jobs").set({ dispatched_at: new Date() })
      .where("organisation_id", "=", actor.organisationId).where("id", "=", job.id).execute());
  }
}

export async function startCampaignRun(actor: Actor, campaignId: string, force: boolean): Promise<string> {
  authorise(actor, "campaigns.create");
  const created = await withUser(actor, async (tx) => {
    const campaign = await tx.selectFrom("discovery_campaigns").select(["created_by", "assigned_to"])
      .where("organisation_id", "=", actor.organisationId).where("id", "=", campaignId).executeTakeFirst();
    if (!campaign) throw notFound("The campaign");
    if (!can(actor, "campaigns.manage_any") && campaign.created_by !== actor.userId && campaign.assigned_to !== actor.userId) {
      throw new AppError("forbidden", "You can only run campaigns you created or that are assigned to you.");
    }
    const result = await createCampaignRun(tx, { organisationId: actor.organisationId, campaignId, requestedBy: actor.userId, trigger: "manual", force });
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "campaign.run", entityType: "discovery_run", entityId: result.runId, details: { campaignId, force } });
    return result;
  });
  await markDispatched(actor, created.job);
  return created.runId;
}

export async function cancelRun(actor: Actor, runId: string) {
  await withUser(actor, async (tx) => {
    const updated = await tx.updateTable("background_jobs").set({ cancel_requested_at: new Date() })
      .where("organisation_id", "=", actor.organisationId).where("run_id", "=", runId)
      .where("status", "in", ["queued", "running", "retrying"]).returning("id").executeTakeFirst();
    if (!updated) throw new AppError("conflict", "This run has already finished, or it belongs to someone else.");
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "run.cancel", entityType: "discovery_run", entityId: runId });
  });
}

export async function getRun(actor: Actor, runId: string) {
  return withUser(actor, async (tx) => {
    const run = await tx.selectFrom("discovery_runs as r")
      .leftJoin("discovery_campaigns as c", "c.id", "r.campaign_id")
      .leftJoin("customer_segments as s", "s.id", "r.segment_id")
      .leftJoin("profiles as p", "p.id", "r.requested_by")
      .selectAll("r").select(["c.name as campaign_name", "s.name as segment_name", "p.full_name as requester_name", "p.email as requester_email"])
      .where("r.organisation_id", "=", actor.organisationId).where("r.id", "=", runId).executeTakeFirst();
    if (!run) return null;
    const job = await tx.selectFrom("background_jobs").selectAll()
      .where("organisation_id", "=", actor.organisationId).where("run_id", "=", runId).orderBy("created_at", "desc").limit(1).executeTakeFirst();
    const queries = await tx.selectFrom("discovery_run_queries").selectAll()
      .where("organisation_id", "=", actor.organisationId).where("run_id", "=", runId).orderBy("position").execute();
    const counts = await tx.selectFrom("discovery_results")
      .select((eb) => ["decision", eb.fn.countAll<number>().as("count"), eb.fn.countAll<number>().filterWhere("is_new_company", "=", true).as("created")])
      .where("organisation_id", "=", actor.organisationId).where("run_id", "=", runId).groupBy("decision").execute();
    const { credits } = await tx.selectFrom("provider_usage").select(sql<number>`coalesce(sum(counted_credits), 0)`.as("credits"))
      .where("organisation_id", "=", actor.organisationId).where("run_id", "=", runId).executeTakeFirstOrThrow();
    return {
      run, job: job ?? null, queries, credits,
      counts: Object.fromEntries(counts.map((c) => [c.decision, c.count])) as { [K in ResultDecision]?: number },
      created: counts.reduce((sum, c) => sum + c.created, 0),
    };
  });
}

export const RESULTS_PAGE = 50;

export async function listResults(actor: Actor, runId: string, decision: "needs_review" | "accepted" | "rejected" | "error" | "pending" | null, page: number) {
  return withUser(actor, (tx) => tx.selectFrom("discovery_results as r").leftJoin("companies as c", "c.id", "r.company_id")
    .selectAll("r").select(["c.name as company_name", "c.name_established"])
    .where("r.organisation_id", "=", actor.organisationId).where("r.run_id", "=", runId)
    .$if(decision !== null, (q) => q.where("r.decision", "=", decision!))
    .orderBy("r.position").limit(RESULTS_PAGE).offset((page - 1) * RESULTS_PAGE).execute());
}

/** Turns a stored result into a company. Used by the worker and by reviewers, so both leave the same provenance. */
export async function acceptResult(
  tx: Tx,
  context: { organisationId: string; actorId: string | null; canAssign: boolean },
  run: { id: string; kind: RunKind; segment_id: string | null; source_note: string | null; config: unknown },
  result: Pick<Selectable<DiscoveryResults>, "id" | "title" | "url" | "domain" | "snippet" | "fields" | "retrieved_at">,
) {
  let candidate: CompanyCandidate;
  let provenance: Provenance;
  if (run.kind === "campaign") {
    const config = campaignRunConfigSchema.parse(run.config);
    const text = `${result.title ?? ""}\n${result.snippet ?? ""}`;
    candidate = {
      name: result.title && result.domain ? nameFromTitle(result.title, result.domain) : null,
      domain: result.domain, websiteUrl: result.url ? new URL(result.url).origin : null, phone: null, email: null, description: null,
      licensedId: null, segmentId: run.segment_id, // A salesperson reviewing results cannot create companies for a colleague.
      ownerId: context.canAssign || config.assignedTo === context.actorId ? config.assignedTo : null,
      locations: findEmirates(text).filter((e) => config.emirates.includes(e)).map((emirate) => ({ emirate })),
    };
    provenance = {
      origin: "tavily", runId: run.id, sourceUrl: result.url, sourceNote: null, licenceNote: null, exportAllowed: false,
      retrievedAt: result.retrieved_at, supportingText: result.title, confidence: "low",
    };
  } else {
    const fields = importFieldsSchema.parse(result.fields);
    const config = importRunConfigSchema.parse(run.config);
    candidate = {
      name: fields.name, domain: fields.domain, websiteUrl: fields.website, phone: fields.phone, email: fields.email, description: fields.description,
      licensedId: fields.licensedId && config.issuer ? { issuer: config.issuer, value: fields.licensedId } : null,
      segmentId: run.segment_id, ownerId: null,
      locations: [{ emirate: fields.emirate, city: fields.city, district: fields.district, address: fields.address }],
    };
    provenance = {
      origin: run.kind, runId: run.id, sourceUrl: fields.website, sourceNote: run.source_note, licenceNote: config.licenceNote,
      exportAllowed: config.exportAllowed, retrievedAt: result.retrieved_at, supportingText: null, confidence: "medium",
    };
  }
  const outcome = await ingestCompany(tx, context, candidate, provenance);
  await tx.updateTable("discovery_results").set({ decision: "accepted", company_id: outcome.companyId, is_new_company: outcome.isNew, decided_by: context.actorId, decided_at: new Date() })
    .where("organisation_id", "=", context.organisationId).where("id", "=", result.id).execute();
  return outcome;
}

export async function reviewResults(actor: Actor, runId: string, resultIds: string[], decision: "accept" | "reject"): Promise<{ changed: number }> {
  authorise(actor, "results.review");
  return withUser(actor, async (tx) => {
    const run = await tx.selectFrom("discovery_runs").select(["id", "kind", "segment_id", "source_note", "config"])
      .where("organisation_id", "=", actor.organisationId).where("id", "=", runId).executeTakeFirst();
    if (!run) throw notFound("The run");
    // Accepted results already have a company; that is managed on its own page.
    const results = await tx.selectFrom("discovery_results").selectAll()
      .where("organisation_id", "=", actor.organisationId).where("run_id", "=", runId).where("id", "in", resultIds)
      .where("decision", "in", ["needs_review", "rejected"]).orderBy("position").forUpdate().execute();
    let changed = 0;
    for (const result of results) {
      if (decision === "reject") {
        await tx.updateTable("discovery_results").set({ decision: "rejected", decided_by: actor.userId, decided_at: new Date() })
          .where("organisation_id", "=", actor.organisationId).where("id", "=", result.id).execute();
      } else {
        if (!result.domain) throw new AppError("invalid", "A result without a company website cannot be accepted.");
        await acceptResult(tx, { organisationId: actor.organisationId, actorId: actor.userId, canAssign: can(actor, "companies.assign") }, run, result);
      }
      changed++;
    }
    if (changed) await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: `results.${decision}`, entityType: "discovery_run", entityId: runId, details: { count: changed } });
    return { changed };
  });
}

export async function retryJob(actor: Actor, jobId: string) {
  const job = await withUser(actor, async (tx) => {
    const old = await tx.selectFrom("background_jobs").selectAll()
      .where("organisation_id", "=", actor.organisationId).where("id", "=", jobId).executeTakeFirst();
    if (!old) throw notFound("The job");
    if (!can(actor, "jobs.manage_any") && old.created_by !== actor.userId) throw new AppError("forbidden", "You can only retry your own jobs.");
    if (old.status !== "dead_letter" || !isJobType(old.type)) throw new AppError("conflict", "Only failed jobs can be retried.");
    const active = await tx.selectFrom("background_jobs").select("id").where("organisation_id", "=", actor.organisationId)
      .where("type", "=", old.type).where("idempotency_key", "=", old.idempotency_key)
      // Compared in the database: a JavaScript date drops the microseconds.
      .where("created_at", ">", (eb) => eb.selectFrom("background_jobs as o").select("o.created_at").where("o.organisation_id", "=", actor.organisationId).where("o.id", "=", jobId)).executeTakeFirst();
    if (active) throw new AppError("conflict", "This job has already been retried.");
    const next = await insertJob(tx, { organisationId: actor.organisationId, type: old.type, runId: old.run_id ?? old.research_run_id, idempotencyKey: old.idempotency_key, createdBy: actor.userId, progressTotal: old.progress_total });
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "job.retry", entityType: "background_job", entityId: next.id, details: { previousJobId: jobId } });
    return next;
  });
  await markDispatched(actor, job);
}
