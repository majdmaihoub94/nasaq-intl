import { sql } from "kysely";
import type { Tx } from "@/server/db/client";
import { isJobType, JOB_TYPES, type JobType } from "@/server/queue/definitions";

export interface QueuedJob {
  id: string;
  type: JobType;
  attempts: number;
}

/** The column that links each type of job to the record it works on, and the payload key that names it. */
const LINKS = {
  "discovery.campaign": ["run_id", "runId"], "discovery.import": ["run_id", "runId"], "research.company": ["research_run_id", "runId"], "scoring.recalculate": null,
  "contacts.search": ["contact_search_id", "runId"], "contacts.verify": ["contact_id", "contactId"], "outreach.write": ["outreach_draft_id", "draftId"],
} as const satisfies Record<JobType, readonly [string, string] | null>;

/** Returns the open job when the same work is already waiting or running. `runId` is the record the job works on. */
export async function insertJob(
  tx: Tx,
  job: { organisationId: string; type: JobType; runId: string | null; idempotencyKey: string; createdBy: string | null; progressTotal: number },
): Promise<QueuedJob> {
  const definition = JOB_TYPES[job.type];
  const link = LINKS[job.type];
  const inserted = await tx
    .insertInto("background_jobs")
    .values({
      organisation_id: job.organisationId, type: job.type, idempotency_key: job.idempotencyKey, ...(link && job.runId ? { [link[0]]: job.runId } : {}),
      payload: JSON.stringify(definition.payload.parse(link && job.runId ? { [link[1]]: job.runId } : {})), max_attempts: definition.maxAttempts,
      progress_total: job.progressTotal, created_by: job.createdBy,
    })
    .onConflict((c) => c.columns(["organisation_id", "type", "idempotency_key"]).where("status", "in", ["queued", "running", "retrying"]).doNothing())
    .returning(["id", "attempts"])
    .executeTakeFirst();
  const row = inserted ?? (await tx
    .selectFrom("background_jobs")
    .select(["id", "attempts"])
    .where("organisation_id", "=", job.organisationId)
    .where("type", "=", job.type)
    .where("idempotency_key", "=", job.idempotencyKey)
    .where("status", "in", ["queued", "running", "retrying"])
    .executeTakeFirstOrThrow());
  return { ...row, type: job.type };
}

const STALE_HEARTBEAT = sql<Date>`now() - interval '2 minutes'`;

/**
 * Claims a job for this process. A delivery that arrives twice, or after the
 * job finished, gets nothing.
 */
export async function claimJob(tx: Tx, id: string) {
  return tx
    .updateTable("background_jobs")
    .set((eb) => ({
      status: "running", attempts: eb("attempts", "+", 1), started_at: sql<Date>`coalesce(started_at, now())`,
      heartbeat_at: new Date(), error_code: null, error_message: null,
    }))
    .where("id", "=", id)
    .where((eb) => eb.or([
      eb("status", "in", ["queued", "retrying"]),
      eb.and([eb("status", "=", "running"), eb("heartbeat_at", "<", STALE_HEARTBEAT)]),
    ]))
    .returningAll()
    .executeTakeFirst();
}

export async function heartbeatJob(tx: Tx, id: string): Promise<{ cancelled: boolean }> {
  const row = await tx.updateTable("background_jobs").set({ heartbeat_at: new Date() }).where("id", "=", id).returning("cancel_requested_at").executeTakeFirst();
  return { cancelled: !row || row.cancel_requested_at !== null };
}

export async function setJobProgress(tx: Tx, id: string, done: number, total: number) {
  await tx.updateTable("background_jobs").set({ progress_done: done, progress_total: total, heartbeat_at: new Date() }).where("id", "=", id).execute();
}

export async function finishJob(tx: Tx, id: string, outcome: { status: "succeeded" | "partial" | "cancelled" | "dead_letter"; errorCode?: string | null; errorMessage?: string | null }) {
  await tx
    .updateTable("background_jobs")
    .set({ status: outcome.status, error_code: outcome.errorCode ?? null, error_message: outcome.errorMessage ?? null, finished_at: new Date() })
    .where("id", "=", id)
    .execute();
}

export async function scheduleRetry(tx: Tx, id: string, error: { code: string; message: string }) {
  await tx
    .updateTable("background_jobs")
    .set({ status: "retrying", error_code: error.code, error_message: error.message, dispatched_at: new Date() })
    .where("id", "=", id)
    .execute();
}

/**
 * Jobs that PostgreSQL considers open but Redis may have lost: never
 * dispatched, dispatched long ago, or abandoned by a worker that died.
 */
export async function takeStrandedJobs(tx: Tx, limit = 50): Promise<QueuedJob[]> {
  const rows = await tx
    .updateTable("background_jobs")
    .set({ dispatched_at: new Date() })
    .where("id", "in", (eb) => eb
      .selectFrom("background_jobs")
      .select("id")
      .where((w) => w.or([
        w.and([w("status", "=", "queued"), w("dispatched_at", "is", null), w("created_at", "<", sql<Date>`now() - interval '10 seconds'`)]),
        w.and([w("status", "in", ["queued", "retrying"]), w("dispatched_at", "<", sql<Date>`now() - interval '15 minutes'`)]),
        w.and([w("status", "=", "running"), w("heartbeat_at", "<", STALE_HEARTBEAT), w("dispatched_at", "<", STALE_HEARTBEAT)]),
      ]))
      .orderBy("created_at")
      .limit(limit)
      .forUpdate()
      .skipLocked())
    .returning(["id", "type", "attempts"])
    .execute();
  return rows.flatMap((r) => (isJobType(r.type) ? [{ id: r.id, type: r.type, attempts: r.attempts }] : []));
}
