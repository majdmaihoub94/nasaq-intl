import type { Redis } from "ioredis";
import { ProviderError } from "@/domain/providers/errors";
import { withSystem, type Tx } from "@/server/db/client";
import type { DiscoveryProvider } from "@/server/db/types";
import { ChargedProviderError } from "@/server/providers/ai/claude";
import { takeRateSlot } from "@/server/queue/redis";
import { reserveUsage, settleUsage, suspendProvider, type BudgetStop, type UsageLink } from "@/server/repositories/usage";
import type { JobContext } from "./runner";

type Settlement = Omit<Parameters<typeof settleUsage>[3], "status" | "durationMs" | "errorCode">;

/**
 * One paid request: waits for its turn, reserves the cost, calls, then settles
 * the cost and stores the answer in one transaction. Budget stops are returned.
 * Provider errors are settled and thrown.
 */
export async function metered<T>(
  redis: Redis,
  context: Pick<JobContext, "job" | "signal" | "sleep">,
  request: { provider: DiscoveryProvider; operation: string; credits: number } & UsageLink,
  call: (signal: AbortSignal) => Promise<T>,
  settle: (result: T) => Settlement,
  store: (tx: Tx, result: T) => Promise<void>,
): Promise<{ result: T } | { stop: BudgetStop }> {
  const { job, signal, sleep } = context;
  const organisationId = job.organisation_id;
  const perMinute = await withSystem(async (tx) => (await tx.selectFrom("provider_configurations").select("requests_per_minute")
    .where("organisation_id", "=", organisationId).where("provider", "=", request.provider).executeTakeFirst())?.requests_per_minute ?? 1);
  for (let wait = await takeRateSlot(redis, request.provider, perMinute); wait > 0; wait = await takeRateSlot(redis, request.provider, perMinute)) await sleep(wait);
  signal.throwIfAborted();

  const reservation = await withSystem((tx) => reserveUsage(tx, { organisationId, ...request, jobId: job.id }));
  if (!reservation.ok) return { stop: reservation.reason };
  const startedAt = performance.now();
  const elapsed = () => Math.round(performance.now() - startedAt);
  try {
    const result = await call(signal);
    const durationMs = elapsed();
    await withSystem(async (tx) => {
      await settleUsage(tx, organisationId, reservation.usageId, { ...settle(result), status: "settled", durationMs });
      await store(tx, result);
    });
    return { result };
  } catch (error) {
    if (!(error instanceof ProviderError)) {
      // Aborted or failed after the request left. Keep the estimate, since it may have been charged.
      await withSystem((tx) => tx.updateTable("provider_usage").set({ status: "settled", error_code: signal.aborted ? "aborted" : "internal", duration_ms: elapsed(), settled_at: new Date() })
        .where("organisation_id", "=", organisationId).where("id", "=", reservation.usageId).where("status", "=", "reserved").execute());
      throw error;
    }
    const status = error.details.httpStatus;
    await withSystem(async (tx) => {
      await settleUsage(tx, organisationId, reservation.usageId, {
        // An error status is not charged. A timeout might be, so its estimate stands.
        status: status !== undefined && status >= 400 ? "released" : "settled", httpStatus: status, errorCode: error.kind, durationMs: elapsed(),
        ...(error instanceof ChargedProviderError ? aiSettlement(error.usage) : {}),
      });
      if (error.kind === "auth" || error.kind === "quota") await suspendProvider(tx, organisationId, request.provider, error.message);
    });
    throw error;
  }
}

export const aiSettlement = (usage: ChargedProviderError["usage"]): Settlement => ({
  actualCredits: usage.cents, httpStatus: 200, requestId: usage.requestId, model: usage.model, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens,
});
