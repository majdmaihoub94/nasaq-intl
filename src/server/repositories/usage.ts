import { sql } from "kysely";
import { startOfUaeDay, startOfUaeMonth } from "@/domain/discovery/schedule";
import type { Tx } from "@/server/db/client";
import type { DiscoveryProvider } from "@/server/db/types";

export interface Spend {
  today: number;
  month: number;
}

export async function providerSpend(tx: Tx, organisationId: string, provider: DiscoveryProvider, now = new Date()): Promise<Spend> {
  const day = startOfUaeDay(now);
  const row = await tx
    .selectFrom("provider_usage")
    .select([
      sql<number>`coalesce(sum(counted_credits) filter (where created_at >= ${day}), 0)`.as("today"),
      sql<number>`coalesce(sum(counted_credits), 0)`.as("month"),
    ])
    .where("organisation_id", "=", organisationId)
    .where("provider", "=", provider)
    .where("created_at", ">=", startOfUaeMonth(now))
    .executeTakeFirstOrThrow();
  return row;
}

export async function campaignSpendToday(tx: Tx, organisationId: string, campaignId: string, now = new Date()): Promise<number> {
  const row = await tx
    .selectFrom("provider_usage")
    .select(sql<number>`coalesce(sum(counted_credits), 0)`.as("credits"))
    .where("organisation_id", "=", organisationId)
    .where("campaign_id", "=", campaignId)
    .where("created_at", ">=", startOfUaeDay(now))
    .executeTakeFirstOrThrow();
  return row.credits;
}

export const BUDGET_STOPS = {
  provider_disabled: "The provider is turned off in Settings",
  provider_suspended: "The provider is suspended and needs an administrator",
  daily_budget: "The provider's daily budget has been reached",
  monthly_budget: "The provider's monthly budget has been reached",
  campaign_budget: "The campaign's daily budget has been reached",
} as const;
export type BudgetStop = keyof typeof BUDGET_STOPS;

/** Reserves credits or says why not. The row lock makes concurrent reservations queue up. */
export async function reserveUsage(
  tx: Tx,
  request: { organisationId: string; provider: DiscoveryProvider; operation: string; credits: number; campaignId: string | null; runId: string; jobId: string },
  now = new Date(),
): Promise<{ ok: true; usageId: string } | { ok: false; reason: BudgetStop }> {
  const config = await tx
    .selectFrom("provider_configurations")
    .selectAll()
    .where("organisation_id", "=", request.organisationId)
    .where("provider", "=", request.provider)
    .forUpdate()
    .executeTakeFirst();
  if (!config?.enabled) return { ok: false, reason: "provider_disabled" };
  if (config.suspended_at) return { ok: false, reason: "provider_suspended" };

  const spend = await providerSpend(tx, request.organisationId, request.provider, now);
  if (spend.month + request.credits > config.monthly_credit_budget) return { ok: false, reason: "monthly_budget" };
  if (spend.today + request.credits > config.daily_credit_budget) return { ok: false, reason: "daily_budget" };
  if (request.campaignId) {
    const campaign = await tx
      .selectFrom("discovery_campaigns")
      .select("daily_credit_budget")
      .where("organisation_id", "=", request.organisationId)
      .where("id", "=", request.campaignId)
      .executeTakeFirstOrThrow();
    const used = await campaignSpendToday(tx, request.organisationId, request.campaignId, now);
    if (used + request.credits > campaign.daily_credit_budget) return { ok: false, reason: "campaign_budget" };
  }

  const usage = await tx
    .insertInto("provider_usage")
    .values({
      organisation_id: request.organisationId, provider: request.provider, operation: request.operation,
      campaign_id: request.campaignId, run_id: request.runId, job_id: request.jobId,
      estimated_credits: request.credits, unit_cost_usd: config.unit_cost_usd, created_at: now,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  return { ok: true, usageId: usage.id };
}

export async function settleUsage(
  tx: Tx,
  organisationId: string,
  usageId: string,
  outcome: { status: "settled" | "released"; actualCredits?: number | null; httpStatus?: number | null; errorCode?: string | null; requestId?: string | null; durationMs: number },
) {
  await tx
    .updateTable("provider_usage")
    .set({
      status: outcome.status, actual_credits: outcome.actualCredits ?? null, http_status: outcome.httpStatus ?? null,
      error_code: outcome.errorCode ?? null, provider_request_id: outcome.requestId ?? null, duration_ms: outcome.durationMs, settled_at: new Date(),
    })
    .where("organisation_id", "=", organisationId)
    .where("id", "=", usageId)
    .execute();
}

export async function suspendProvider(tx: Tx, organisationId: string, provider: DiscoveryProvider, reason: string) {
  await tx
    .updateTable("provider_configurations")
    .set({ suspended_at: new Date(), suspended_reason: reason })
    .where("organisation_id", "=", organisationId)
    .where("provider", "=", provider)
    .where("suspended_at", "is", null)
    .execute();
}
