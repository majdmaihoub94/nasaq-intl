import { sql } from "kysely";
import { z } from "zod";
import { domainMatches } from "@/domain/companies/normalise";
import { estimateRun } from "@/domain/discovery/plan";
import { nextRunAt } from "@/domain/discovery/schedule";
import { EMIRATES } from "@/domain/geography";
import { authorise, can, type Actor } from "@/server/auth/permissions";
import { withUser, type Tx } from "@/server/db/client";
import { AppError, notFound } from "@/server/errors";
import { getProvider } from "@/server/providers/discovery/registry";
import { audit } from "@/server/repositories/audit";
import { providerSpend } from "@/server/repositories/usage";
import { buildPlan, loadKeywords } from "./runs";

const optionalText = (max: number) => z.string().trim().max(max).transform((v) => v || null);
const keywordList = z.array(z.string().trim().min(2, "Keywords need at least 2 characters").max(100)).max(50);

export const campaignInput = z.object({
  name: z.string().trim().min(2, "Enter a name").max(120),
  segmentId: z.uuid("Choose a segment"),
  emirates: z.array(z.enum(EMIRATES)).min(1, "Choose at least one emirate"),
  city: optionalText(80),
  district: optionalText(80),
  languages: z.array(z.enum(["en", "ar"])).min(1, "Choose at least one language"),
  extraKeywords: keywordList,
  excludedKeywords: keywordList,
  maxResults: z.coerce.number().int().min(1).max(500),
  maxQueries: z.coerce.number().int().min(1).max(100),
  researchDepth: z.enum(["basic", "advanced"]),
  dailyCreditBudget: z.coerce.number().int().min(1).max(10_000),
  frequency: z.enum(["manual", "daily", "weekly", "monthly"]),
  assignedTo: z.uuid().nullable(),
});
export type CampaignInput = z.infer<typeof campaignInput>;

async function assertAssignee(tx: Tx, actor: Actor, userId: string | null) {
  if (!userId) return;
  if (!can(actor, "companies.assign") && userId !== actor.userId) throw new AppError("forbidden", "You can only assign campaigns to yourself.");
  const member = await tx.selectFrom("organisation_members").select("id")
    .where("organisation_id", "=", actor.organisationId).where("user_id", "=", userId).where("status", "=", "active").executeTakeFirst();
  if (!member) throw new AppError("invalid", "The selected salesperson is not an active member.");
}

const toColumns = (input: CampaignInput) => ({
  name: input.name, segment_id: input.segmentId, emirates: input.emirates, city: input.city, district: input.district,
  languages: input.languages, extra_keywords: input.extraKeywords, excluded_keywords: input.excludedKeywords,
  max_results: input.maxResults, max_queries: input.maxQueries, research_depth: input.researchDepth,
  daily_credit_budget: input.dailyCreditBudget, frequency: input.frequency, assigned_to: input.assignedTo,
});

export async function saveCampaign(actor: Actor, id: string | null, input: CampaignInput): Promise<string> {
  authorise(actor, "campaigns.create");
  return withUser(actor, async (tx) => {
    await assertAssignee(tx, actor, input.assignedTo);
    const values = toColumns(input);
    if (!id) {
      const row = await tx.insertInto("discovery_campaigns").values({
        ...values, organisation_id: actor.organisationId, created_by: actor.userId, next_run_at: nextRunAt(input.frequency, new Date()),
      }).returning("id").executeTakeFirstOrThrow();
      await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "campaign.create", entityType: "discovery_campaign", entityId: row.id });
      return row.id;
    }
    const current = await requireEditable(tx, actor, id);
    await tx.updateTable("discovery_campaigns").set({
      ...values,
      // Editing other settings keeps the existing schedule.
      next_run_at: current.status === "active" ? (current.frequency === input.frequency ? current.next_run_at : nextRunAt(input.frequency, new Date())) : null,
    }).where("organisation_id", "=", actor.organisationId).where("id", "=", id).execute();
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "campaign.update", entityType: "discovery_campaign", entityId: id });
    return id;
  });
}

async function requireEditable(tx: Tx, actor: Actor, id: string) {
  const campaign = await tx.selectFrom("discovery_campaigns").selectAll()
    .where("organisation_id", "=", actor.organisationId).where("id", "=", id).executeTakeFirst();
  if (!campaign) throw notFound("The campaign");
  if (!canEditCampaign(actor, campaign)) throw new AppError("forbidden", "You can only change campaigns you created or that are assigned to you.");
  return campaign;
}

export const canEditCampaign = (actor: Actor, campaign: { created_by: string | null; assigned_to: string | null }) =>
  can(actor, "campaigns.manage_any") || campaign.created_by === actor.userId || campaign.assigned_to === actor.userId;

export async function setCampaignStatus(actor: Actor, id: string, status: "active" | "paused" | "archived") {
  await withUser(actor, async (tx) => {
    const campaign = await requireEditable(tx, actor, id);
    await tx.updateTable("discovery_campaigns").set({ status, next_run_at: status === "active" ? nextRunAt(campaign.frequency, new Date()) : null })
      .where("organisation_id", "=", actor.organisationId).where("id", "=", id).execute();
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: `campaign.${status}`, entityType: "discovery_campaign", entityId: id });
  });
}

export async function listCampaigns(actor: Actor, includeArchived: boolean) {
  return withUser(actor, (tx) => tx.selectFrom("discovery_campaigns as c")
    .innerJoin("customer_segments as s", "s.id", "c.segment_id").leftJoin("profiles as p", "p.id", "c.assigned_to")
    .select(["c.id", "c.name", "c.status", "c.emirates", "c.frequency", "c.next_run_at", "c.last_run_at", "s.name as segment_name", "p.full_name as assignee_name", "p.email as assignee_email"])
    .select((eb) => [
      eb.selectFrom("discovery_runs as r").select("r.status").whereRef("r.campaign_id", "=", "c.id").orderBy("r.created_at", "desc").limit(1).as("last_status"),
      eb.selectFrom("discovery_results as d").innerJoin("discovery_runs as r", "r.id", "d.run_id").select((e) => e.fn.countAll<number>().as("n"))
        .whereRef("r.campaign_id", "=", "c.id").where("d.is_new_company", "=", true).as("companies_found"),
      eb.selectFrom("discovery_results as d").innerJoin("discovery_runs as r", "r.id", "d.run_id").select((e) => e.fn.countAll<number>().as("n"))
        .whereRef("r.campaign_id", "=", "c.id").where("d.decision", "=", "needs_review").as("to_review"),
    ])
    .where("c.organisation_id", "=", actor.organisationId)
    .$if(!includeArchived, (q) => q.where("c.status", "<>", "archived"))
    .orderBy("c.created_at", "desc").limit(200).execute());
}

export async function getCampaign(actor: Actor, id: string) {
  return withUser(actor, async (tx) => {
    const campaign = await tx.selectFrom("discovery_campaigns as c").innerJoin("customer_segments as s", "s.id", "c.segment_id")
      .leftJoin("profiles as p", "p.id", "c.assigned_to").selectAll("c")
      .select(["s.name as segment_name", "p.full_name as assignee_name", "p.email as assignee_email"])
      .where("c.organisation_id", "=", actor.organisationId).where("c.id", "=", id).executeTakeFirst();
    return campaign ?? null;
  });
}

/** What the next run would do and cost, against what is left in each budget. */
export async function estimateCampaign(actor: Actor, id: string) {
  return withUser(actor, async (tx) => {
    const campaign = await tx.selectFrom("discovery_campaigns").selectAll()
      .where("organisation_id", "=", actor.organisationId).where("id", "=", id).executeTakeFirst();
    if (!campaign) throw notFound("The campaign");
    const { done } = await tx.selectFrom("discovery_run_queries as q").innerJoin("discovery_runs as r", "r.id", "q.run_id")
      .select((eb) => eb.fn.countAll<number>().as("done"))
      .where("r.organisation_id", "=", actor.organisationId).where("r.campaign_id", "=", id).where("q.status", "=", "done").executeTakeFirstOrThrow();
    const plan = buildPlan(campaign, await loadKeywords(tx, actor.organisationId, campaign.segment_id), done);
    const provider = getProvider(campaign.provider);
    const config = await tx.selectFrom("provider_configurations").selectAll()
      .where("organisation_id", "=", actor.organisationId).where("provider", "=", campaign.provider).executeTakeFirst();
    const spend = await providerSpend(tx, actor.organisationId, campaign.provider);
    const { used } = await tx.selectFrom("provider_usage").select(sql<number>`coalesce(sum(counted_credits), 0)`.as("used"))
      .where("organisation_id", "=", actor.organisationId).where("campaign_id", "=", id)
      .where("created_at", ">=", sql<Date>`date_trunc('day', now() at time zone 'Asia/Dubai') at time zone 'Asia/Dubai'`).executeTakeFirstOrThrow();
    const { credits, costUsd } = estimateRun(plan.queries.length, campaign.research_depth, config?.unit_cost_usd ?? 0);
    const available = Math.max(0, Math.min(
      campaign.daily_credit_budget - used, (config?.daily_credit_budget ?? 0) - spend.today, (config?.monthly_credit_budget ?? 0) - spend.month));
    return {
      queries: plan.queries, totalCombinations: plan.totalCombinations, credits, costUsd, available,
      configurationProblem: provider.configurationProblem(),
      providerProblem: !config?.enabled ? "The provider is turned off in Settings." : config.suspended_at ? `The provider is suspended: ${config.suspended_reason}` : null,
    };
  });
}

export async function listCampaignRuns(actor: Actor, campaignId: string | null, limit = 20) {
  return withUser(actor, (tx) => tx.selectFrom("discovery_runs as r").leftJoin("discovery_campaigns as c", "c.id", "r.campaign_id")
    .select(["r.id", "r.kind", "r.status", "r.trigger", "r.created_at", "r.finished_at", "r.stop_reason", "r.error_message", "r.source_note", "r.campaign_id", "c.name as campaign_name"])
    .select((eb) => [
      eb.selectFrom("discovery_results as d").select((e) => e.fn.countAll<number>().as("n")).whereRef("d.run_id", "=", "r.id").where("d.is_new_company", "=", true).as("created"),
      eb.selectFrom("discovery_results as d").select((e) => e.fn.countAll<number>().as("n")).whereRef("d.run_id", "=", "r.id").where("d.decision", "=", "needs_review").as("to_review"),
      eb.selectFrom("provider_usage as u").select((e) => e.fn.coalesce(e.fn.sum<number>("u.counted_credits"), e.lit(0)).as("n")).whereRef("u.run_id", "=", "r.id").as("credits"),
    ])
    .where("r.organisation_id", "=", actor.organisationId)
    .$if(campaignId !== null, (q) => q.where("r.campaign_id", "=", campaignId))
    .orderBy("r.created_at", "desc").limit(limit).execute());
}

export const organisationInput = z.object({
  name: z.string().trim().min(2, "Enter a name").max(120),
  snippetRetentionDays: z.coerce.number().int().min(7).max(730),
  excludedDomains: z.array(z.string().trim().toLowerCase()
    .regex(/^(?!-)[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)+$/u, "Enter plain domains such as example.com")).max(1000)
    .transform((list) => [...new Set(list)].filter((d, i, all) => !domainMatches(d, all.filter((_, j) => j !== i)))),
});

export async function getOrganisation(actor: Actor) {
  return withUser(actor, (tx) => tx.selectFrom("organisations").selectAll().where("id", "=", actor.organisationId).executeTakeFirstOrThrow());
}

export async function saveOrganisation(actor: Actor, input: z.infer<typeof organisationInput>) {
  authorise(actor, "organisation.manage");
  await withUser(actor, async (tx) => {
    await tx.updateTable("organisations").set({ name: input.name, snippet_retention_days: input.snippetRetentionDays, excluded_domains: input.excludedDomains })
      .where("id", "=", actor.organisationId).execute();
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "organisation.update", entityType: "organisation", entityId: actor.organisationId });
  });
}
