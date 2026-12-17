import { Queue } from "bullmq";
import { env } from "@/server/env";
import { log } from "@/server/log";
import { JOB_TYPES, type JobType, type QueueName } from "./definitions";
import { producerRedis } from "./redis";

const store = globalThis as unknown as { __nasaqQueues?: Map<QueueName, Queue> };

async function queue(name: QueueName): Promise<Queue> {
  const connection = await producerRedis();
  const queues = (store.__nasaqQueues ??= new Map<QueueName, Queue>());
  const existing = queues.get(name);
  if (existing) return existing;
  const created = new Queue(name, { connection, prefix: env().QUEUE_PREFIX });
  created.on("error", (error) => log.warn("Queue error", { queue: name, error: error.message }));
  queues.set(name, created);
  return created;
}

/**
 * Tells BullMQ that a saved job is ready. Retries are separate deliveries with
 * their own id, because PostgreSQL decides whether and when to retry.
 */
export async function dispatch(job: { id: string; type: JobType; attempts: number }, delayMs = 0): Promise<boolean> {
  try {
    const target = await queue(JOB_TYPES[job.type].queue);
    await target.add(job.type, { jobId: job.id }, {
      jobId: `${job.id}_${job.attempts}`,
      delay: delayMs,
      attempts: 1,
      removeOnComplete: true,
      removeOnFail: true,
    });
    return true;
  } catch (error) {
    log.warn("Could not dispatch job now; the worker will pick it up", { jobId: job.id, error: (error as Error).message });
    return false;
  }
}

export async function closeQueues() {
  for (const q of store.__nasaqQueues?.values() ?? []) await q.close().catch(() => {});
  delete store.__nasaqQueues;
}
