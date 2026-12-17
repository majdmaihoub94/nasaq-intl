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

/** Locks the provider's row, so that concurrent reservations queue up, and checks its limits. */
async function checkBudget(tx: Tx, request: { organisationId: string; provider: DiscoveryProvider; credits: number }, now: Date) {
  const config = await tx
    .selectFrom("provider_configurations")
    .selectAll()
    .where("organisation_id", "=", request.organisationId)
    .where("provider", "=", request.provider)
    .forUpdate()
    .executeTakeFirst();
  if (!config?.enabled) return { ok: false, reason: "provider_disabled" } as const;
  if (config.suspended_at) return { ok: false, reason: "provider_suspended" } as const;

  const spend = await providerSpend(tx, request.organisationId, request.provider, now);
  if (spend.month + request.credits > config.monthly_credit_budget) return { ok: false, reason: "monthly_budget" } as const;
  if (spend.today + request.credits > config.daily_credit_budget) return { ok: false, reason: "daily_budget" } as const;
  return { ok: true, config } as const;
}

/** Asks whether a later request could be paid for, without reserving anything. */
export async function budgetStop(tx: Tx, request: { organisationId: string; provider: DiscoveryProvider; credits: number }, now = new Date()): Promise<BudgetStop | null> {
  const check = await checkBudget(tx, request, now);
  return check.ok ? null : check.reason;
}

/** What a request was for. */
export interface UsageLink { campaignId?: string | null; runId?: string; researchRunId?: string; contactSearchId?: string; contactId?: string; outreachDraftId?: string }
interface Reservation extends UsageLink { organisationId: string; provider: DiscoveryProvider; operation: string; credits: number; jobId: string }

/** Reserves credits or says why not. */
export async function reserveUsage(tx: Tx, request: Reservation, now = new Date()): Promise<{ ok: true; usageId: string } | { ok: false; reason: BudgetStop }> {
  const check = await checkBudget(tx, request, now);
  if (!check.ok) return check;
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
      campaign_id: request.campaignId ?? null, run_id: request.runId ?? null, research_run_id: request.researchRunId ?? null, job_id: request.jobId,
      contact_search_id: request.contactSearchId ?? null, contact_id: request.contactId ?? null, outreach_draft_id: request.outreachDraftId ?? null,
      estimated_credits: request.credits, unit_cost_usd: check.config.unit_cost_usd, created_at: now,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  return { ok: true, usageId: usage.id };
}

export async function settleUsage(
  tx: Tx,
  organisationId: string,
  usageId: string,
  outcome: { status: "settled" | "released"; actualCredits?: number | null; httpStatus?: number | null; errorCode?: string | null; requestId?: string | null; durationMs: number; model?: string; inputTokens?: number; outputTokens?: number },
) {
  await tx
    .updateTable("provider_usage")
    .set({
      status: outcome.status, actual_credits: outcome.actualCredits ?? null, http_status: outcome.httpStatus ?? null,
      error_code: outcome.errorCode ?? null, provider_request_id: outcome.requestId ?? null, duration_ms: outcome.durationMs, settled_at: new Date(),
      model: outcome.model ?? null, input_tokens: outcome.inputTokens ?? null, output_tokens: outcome.outputTokens ?? null,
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
