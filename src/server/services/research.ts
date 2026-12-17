import { sql } from "kysely";
import { z } from "zod";
import { authorise, can, type Actor } from "@/server/auth/permissions";
import { withUser, type Tx } from "@/server/db/client";
import type { ResearchTrigger } from "@/server/db/types";
import { AppError, isUniqueViolation, notFound } from "@/server/errors";
import { claude } from "@/server/providers/ai/claude";
import { firecrawl } from "@/server/providers/web/firecrawl";
import { audit } from "@/server/repositories/audit";
import { insertJob, type QueuedJob } from "@/server/repositories/jobs";
import { requireEditable } from "./companies";
import { markDispatched } from "./runs";

/** Research older than this is offered again, and repeating it sooner needs a confirmation. */
export const RESEARCH_FRESH_DAYS = 30;
export const BULK_LIMIT = 50;

export const researchProblems = () => [firecrawl.configurationProblem(), claude.configurationProblem()].filter((p) => p !== null);

/** Creates a run and its job in the caller's transaction. Dispatch after commit. */
export async function createResearchRun(
  tx: Tx,
  input: { organisationId: string; companyId: string; requestedBy: string | null; trigger: ResearchTrigger; force: boolean },
): Promise<{ runId: string; job: QueuedJob }> {
  const { organisationId, companyId } = input;
  const problems = researchProblems();
  if (problems.length) throw new AppError("unavailable", `Research is not configured. ${problems.join(" ")}`);
  const company = await tx.selectFrom("companies as c").innerJoin("organisations as o", "o.id", "c.organisation_id")
    .select(["c.website_url", "c.canonical_domain", "c.researched_at", "o.research_max_pages", "o.research_max_attempts"])
    .select(sql<boolean>`coalesce(c.researched_at > now() - make_interval(days => ${RESEARCH_FRESH_DAYS}), false)`.as("fresh"))
    .where("c.organisation_id", "=", organisationId).where("c.id", "=", companyId).where("c.merged_into_id", "is", null).executeTakeFirst();
  if (!company) throw notFound("The company");
  if (!company.website_url || !company.canonical_domain) throw new AppError("invalid", "Add the company's own website before researching it.");
  const { attempts } = await tx.selectFrom("company_research_runs").select((eb) => eb.fn.countAll<number>().as("attempts"))
    .where("organisation_id", "=", organisationId).where("company_id", "=", companyId).where("started_at", "is not", null)
    .where("created_at", ">", sql<Date>`now() - interval '30 days'`).executeTakeFirstOrThrow();
  if (attempts >= company.research_max_attempts) {
    throw new AppError("conflict", `This company has been researched ${attempts} times in 30 days, which is the limit. An administrator can change it in Settings.`);
  }
  if (company.fresh && !input.force) throw new AppError("confirm", `This website was read within the last ${RESEARCH_FRESH_DAYS} days. Reading it again uses credits and may find nothing new.`);
  try {
    const run = await tx.insertInto("company_research_runs").values({
      organisation_id: organisationId, company_id: companyId, trigger: input.trigger, website_url: company.website_url, max_pages: company.research_max_pages, requested_by: input.requestedBy,
    }).returning("id").executeTakeFirstOrThrow();
    // Pages, then the extraction and the advice.
    const job = await insertJob(tx, { organisationId, type: "research.company", runId: run.id, idempotencyKey: run.id, createdBy: input.requestedBy, progressTotal: company.research_max_pages + 2 });
    return { runId: run.id, job };
  } catch (error) {
    if (isUniqueViolation(error, "company_research_runs_one_active_key")) throw new AppError("conflict", "This company is already being researched.");
    throw error;
  }
}

export async function startResearch(actor: Actor, companyId: string, force: boolean) {
  const created = await withUser(actor, async (tx) => {
    await requireEditable(tx, actor, companyId);
    const result = await createResearchRun(tx, { organisationId: actor.organisationId, companyId, requestedBy: actor.userId, trigger: "manual", force });
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "research.start", entityType: "company", entityId: companyId, details: { runId: result.runId, force } });
    return result;
  });
  await markDispatched(actor, created.job);
}

/** Runs work that may fail for a reason the user can read, without losing the rest of the transaction. */
export async function unlessRefused<T>(tx: Tx, work: () => Promise<T>): Promise<{ done: T } | { refused: string }> {
  await sql`savepoint optional_step`.execute(tx);
  try {
    const done = await work();
    await sql`release savepoint optional_step`.execute(tx);
    return { done };
  } catch (error) {
    await sql`rollback to savepoint optional_step`.execute(tx);
    if (!(error instanceof AppError)) throw error;
    return { refused: error.message };
  }
}

/** Recently researched companies are left out rather than paid for twice. */
export async function startBulkResearch(actor: Actor, companyIds: string[]): Promise<{ started: number; skipped: number; reason: string | null }> {
  authorise(actor, "research.bulk");
  const problems = researchProblems();
  if (problems.length) throw new AppError("unavailable", `Research is not configured. ${problems.join(" ")}`);
  const { jobs, refusals } = await withUser(actor, async (tx) => {
    const jobs: QueuedJob[] = [];
    const refusals: string[] = [];
    for (const companyId of companyIds) {
      const outcome = await unlessRefused(tx, () => createResearchRun(tx, { organisationId: actor.organisationId, companyId, requestedBy: actor.userId, trigger: "bulk", force: false }));
      if ("done" in outcome) jobs.push(outcome.done.job);
      else refusals.push(outcome.refused);
    }
    if (jobs.length) await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "research.bulk", entityType: "company", details: { requested: companyIds.length, started: jobs.length } });
    return { jobs, refusals };
  });
  for (const job of jobs) await markDispatched(actor, job);
  return { started: jobs.length, skipped: refusals.length, reason: refusals[0] ?? null };
}

export async function cancelResearch(actor: Actor, runId: string) {
  await withUser(actor, async (tx) => {
    const updated = await tx.updateTable("background_jobs").set({ cancel_requested_at: new Date() })
      .where("organisation_id", "=", actor.organisationId).where("research_run_id", "=", runId)
      .where("status", "in", ["queued", "running", "retrying"]).returning("id").executeTakeFirst();
    if (!updated) throw new AppError("conflict", "This research has already finished, or it belongs to someone else.");
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "research.cancel", entityType: "company_research_run", entityId: runId });
  });
}

export const RESEARCH_PAGE = 50;
export const researchFilters = z.object({
  show: z.enum(["active", "finished", "failed"]).nullable().catch(null),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});
const STATUSES = { active: ["queued", "running"], finished: ["completed", "partial"], failed: ["failed", "cancelled"] } as const;

export async function listResearch(actor: Actor, filters: z.infer<typeof researchFilters>) {
  return withUser(actor, async (tx) => {
    const org = actor.organisationId;
    const runs = tx.selectFrom("company_research_runs as r").where("r.organisation_id", "=", org).$if(filters.show !== null, (q) => q.where("r.status", "in", STATUSES[filters.show!]));
    const { total } = await runs.select((eb) => eb.fn.countAll<number>().as("total")).executeTakeFirstOrThrow();
    const rows = await runs.innerJoin("companies as c", "c.id", "r.company_id").leftJoin("profiles as p", "p.id", "r.requested_by")
      .leftJoinLateral((eb) => eb.selectFrom("background_jobs as b").select(["b.id as job_id", "b.status as job_status", "b.progress_done", "b.progress_total", "b.cancel_requested_at", "b.created_by as job_creator", "b.error_message as job_error"])
        .whereRef("b.research_run_id", "=", "r.id").orderBy("b.created_at", "desc").limit(1).as("j"), (join) => join.onTrue())
      .select(["r.id", "r.company_id", "r.status", "r.trigger", "r.error_message", "r.claims_kept", "r.created_at", "r.finished_at", "c.name", "c.name_established", "c.canonical_domain",
        "p.full_name as requester_name", "p.email as requester_email", "j.job_id", "j.job_status", "j.progress_done", "j.progress_total", "j.cancel_requested_at", "j.job_creator", "j.job_error"])
      .select((eb) => [
        eb.selectFrom("company_research_pages as g").select((e) => e.fn.countAll<number>().as("n")).whereRef("g.run_id", "=", "r.id").where("g.status", "=", "fetched").as("pages_read"),
        eb.selectFrom("provider_usage as u").select(sql<number>`coalesce(sum(u.counted_credits * u.unit_cost_usd), 0)`.as("cost")).whereRef("u.research_run_id", "=", "r.id").as("cost"),
      ])
      .orderBy("r.created_at", "desc").orderBy("r.id").limit(RESEARCH_PAGE).offset((filters.page - 1) * RESEARCH_PAGE).execute();
    return { rows, total };
  });
}

/** The latest research into one company, with its pages and cost. */
export async function getResearch(actor: Actor, companyId: string) {
  return withUser(actor, async (tx) => {
    const org = actor.organisationId;
    const run = await tx.selectFrom("company_research_runs as r").leftJoin("profiles as p", "p.id", "r.requested_by").selectAll("r").select(["p.full_name as requester_name", "p.email as requester_email"])
      .where("r.organisation_id", "=", org).where("r.company_id", "=", companyId).orderBy("r.created_at", "desc").limit(1).executeTakeFirst();
    if (!run) return null;
    const pages = await tx.selectFrom("company_research_pages").select(["id", "kind", "url", "status", "http_status", "suspicious", "error_message", "retrieved_at"])
      .where("organisation_id", "=", org).where("run_id", "=", run.id).orderBy("position").execute();
    const job = await tx.selectFrom("background_jobs").select(["id", "status", "progress_done", "progress_total", "cancel_requested_at", "created_by", "error_message"])
      .where("organisation_id", "=", org).where("research_run_id", "=", run.id).orderBy("created_at", "desc").limit(1).executeTakeFirst();
    const { cost } = await tx.selectFrom("provider_usage").select(sql<number>`coalesce(sum(counted_credits * unit_cost_usd), 0)`.as("cost"))
      .where("organisation_id", "=", org).where("research_run_id", "=", run.id).executeTakeFirstOrThrow();
    return { run, pages, job: job ?? null, cost, mine: can(actor, "jobs.manage_any") || job?.created_by === actor.userId };
  });
}

export const researchSettingsInput = z.object({
  maxPages: z.coerce.number().int().min(1).max(15), maxAttempts: z.coerce.number().int().min(1).max(20), auto: z.boolean(), autoMinRelevance: z.coerce.number().int().min(0).max(100),
});

export async function saveResearchSettings(actor: Actor, input: z.infer<typeof researchSettingsInput>) {
  authorise(actor, "organisation.manage");
  await withUser(actor, async (tx) => {
    await tx.updateTable("organisations").set({
      research_max_pages: input.maxPages, research_max_attempts: input.maxAttempts, research_auto: input.auto, research_auto_min_relevance: input.autoMinRelevance,
    }).where("id", "=", actor.organisationId).execute();
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "research.settings", entityType: "organisation", entityId: actor.organisationId, details: input });
  });
}
