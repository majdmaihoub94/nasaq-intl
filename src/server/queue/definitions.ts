import { z } from "zod";

/** Job types that have a handler. Other types cannot be enqueued. */
export const JOB_TYPES = {
  "discovery.campaign": { label: "Campaign search", queue: "discovery", maxAttempts: 4, payload: z.object({ runId: z.uuid() }) },
  "discovery.import": { label: "Import", queue: "imports", maxAttempts: 4, payload: z.object({ runId: z.uuid() }) },
  "research.company": { label: "Company research", queue: "research", maxAttempts: 4, payload: z.object({ runId: z.uuid() }) },
  "scoring.recalculate": { label: "Score recalculation", queue: "research", maxAttempts: 4, payload: z.object({}) },
} as const;

export type JobType = keyof typeof JOB_TYPES;
export type QueueName = (typeof JOB_TYPES)[JobType]["queue"];
export const QUEUES: QueueName[] = ["discovery", "imports", "research"];

export const isJobType = (value: string): value is JobType => Object.hasOwn(JOB_TYPES, value);

/** 5s, 20s, 80s and so on, capped at ten minutes, with up to 25% jitter. */
export function backoffMs(attempt: number, random = Math.random()): number {
  const base = Math.min(5_000 * 4 ** (attempt - 1), 600_000);
  return Math.round(base * (1 - 0.25 * random));
}
