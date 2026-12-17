import type { Selectable } from "kysely";
import { ProviderError } from "@/domain/providers/errors";
import { withSystem } from "@/server/db/client";
import type { BackgroundJobs } from "@/server/db/types";
import { log } from "@/server/log";
import { backoffMs, isJobType, type JobType } from "@/server/queue/definitions";
import { dispatch } from "@/server/queue/dispatch";
import { claimJob, finishJob, heartbeatJob, scheduleRetry, setJobProgress } from "@/server/repositories/jobs";

export class JobCancelled extends Error {
  override readonly name = "JobCancelled";
}
export class WorkerStopping extends Error {
  override readonly name = "WorkerStopping";
}

export interface JobContext {
  job: Selectable<BackgroundJobs>;
  /** Aborts on cancellation and on shutdown. Pass it to every slow operation. */
  signal: AbortSignal;
  progress(done: number, total: number): Promise<void>;
  sleep(ms: number): Promise<void>;
}

export interface JobHandler {
  run(context: JobContext): Promise<"succeeded" | "partial">;
  /** Leaves the domain record in a final state once there will be no further attempt. */
  abandon(job: Selectable<BackgroundJobs>, outcome: "cancelled" | "failed", message: string): Promise<void>;
}

const HEARTBEAT_MS = 3_000;

function describe(error: unknown): { code: string; message: string; retryable: boolean; retryAfterMs: number } {
  if (error instanceof ProviderError) {
    return { code: error.kind, message: error.message, retryable: error.retryable, retryAfterMs: error.details.retryAfterMs ?? 0 };
  }
  // Database and programming errors may name internals, so the page gets a
  // general message and the log gets the detail.
  return { code: "internal", message: "An internal error stopped this job. The worker log has details.", retryable: true, retryAfterMs: 0 };
}

export async function processJob(jobId: string, handlers: Record<JobType, JobHandler>, shutdown: AbortSignal): Promise<void> {
  const job = await withSystem((tx) => claimJob(tx, jobId));
  if (!job) return;
  if (!isJobType(job.type)) {
    await withSystem((tx) => finishJob(tx, job.id, { status: "dead_letter", errorCode: "unknown_type", errorMessage: "This worker does not support this job type." }));
    return;
  }
  const handler = handlers[job.type];
  const controller = new AbortController();
  const stop = () => controller.abort(new WorkerStopping("Worker is stopping"));
  if (shutdown.aborted) stop();
  else shutdown.addEventListener("abort", stop, { once: true });

  const beat = async () => {
    const { cancelled } = await withSystem((tx) => heartbeatJob(tx, job.id));
    if (cancelled) controller.abort(new JobCancelled("Cancelled by a user"));
  };
  const timer = setInterval(() => beat().catch((error) => log.warn("Heartbeat failed", { jobId: job.id, error })), HEARTBEAT_MS);

  const context: JobContext = {
    job,
    signal: controller.signal,
    progress: (done, total) => withSystem((tx) => setJobProgress(tx, job.id, done, total)),
    sleep: (ms) => new Promise<void>((resolve, reject) => {
      controller.signal.throwIfAborted();
      const aborted = () => {
        clearTimeout(wait);
        reject(controller.signal.reason);
      };
      const wait = setTimeout(() => {
        controller.signal.removeEventListener("abort", aborted);
        resolve();
      }, ms);
      controller.signal.addEventListener("abort", aborted, { once: true });
    }),
  };

  try {
    if (job.cancel_requested_at) throw new JobCancelled("Cancelled by a user");
    const status = await handler.run(context);
    await withSystem((tx) => finishJob(tx, job.id, { status }));
    log.info("Job finished", { jobId: job.id, type: job.type, status, attempt: job.attempts });
  } catch (error) {
    if (error instanceof JobCancelled) {
      await handler.abandon(job, "cancelled", error.message);
      await withSystem((tx) => finishJob(tx, job.id, { status: "cancelled" }));
      return;
    }
    if (error instanceof WorkerStopping) {
      // Not a failure. Hand it back for the next worker without using an attempt.
      await withSystem((tx) => tx.updateTable("background_jobs").set({ status: "queued", dispatched_at: null, attempts: job.attempts - 1 }).where("id", "=", job.id).execute());
      return;
    }
    const failure = describe(error);
    log.error("Job attempt failed", { jobId: job.id, type: job.type, attempt: job.attempts, code: failure.code, error });
    if (failure.retryable && job.attempts < job.max_attempts) {
      const delay = Math.max(backoffMs(job.attempts), failure.retryAfterMs);
      await withSystem((tx) => scheduleRetry(tx, job.id, failure));
      await dispatch({ id: job.id, type: job.type, attempts: job.attempts }, delay);
      return;
    }
    await handler.abandon(job, "failed", failure.message);
    await withSystem((tx) => finishJob(tx, job.id, { status: "dead_letter", errorCode: failure.code, errorMessage: failure.message }));
  } finally {
    clearInterval(timer);
    shutdown.removeEventListener("abort", stop);
  }
}
