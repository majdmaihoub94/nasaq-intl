import { createHash } from "node:crypto";
import { AppError } from "@/server/errors";
import { log } from "@/server/log";
import { producerRedis, takeRateSlot } from "@/server/queue/redis";

/**
 * Limits how often something may happen in a minute. Subjects are hashed so
 * emails and addresses are not stored. If Redis is down the action goes ahead:
 * budgets and Supabase's own limits still apply.
 */
export async function limit(action: string, subject: string, perMinute: number) {
  let wait: number;
  try {
    const key = createHash("sha256").update(subject).digest("hex").slice(0, 32);
    wait = await takeRateSlot(await producerRedis(), `action:${action}:${key}`, perMinute);
  } catch (error) {
    log.warn("Rate limit could not be checked", { action, error: (error as Error).message });
    return;
  }
  if (wait > 0) throw new AppError("conflict", "Too many attempts. Wait a minute and try again.");
}
