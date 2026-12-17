import { DEFAULT_EXCLUDED_DOMAINS } from "@/domain/discovery/relevance";
import { INITIAL_COVERAGE } from "@/domain/geography";
import { PROVIDER_DEFAULTS } from "@/domain/providers/defaults";
import { DEFAULT_SCORING_RULES } from "@/domain/scoring";
import { DEFAULT_SEGMENTS } from "@/domain/segments/defaults";
import type { Tx } from "@/server/db/client";
import { audit } from "@/server/repositories/audit";

/** Creates an organisation with its starting segments, limits and first admin. */
export async function createOrganisation(tx: Tx, input: { name: string; admin: { userId: string; email: string; active: boolean } }): Promise<string> {
  const { id: organisationId } = await tx.insertInto("organisations").values({ name: input.name, excluded_domains: [...DEFAULT_EXCLUDED_DOMAINS] })
    .returning("id").executeTakeFirstOrThrow();
  await tx.insertInto("profiles").values({ id: input.admin.userId, email: input.admin.email }).onConflict((c) => c.column("id").doNothing()).execute();
  await tx.insertInto("organisation_members").values({
    organisation_id: organisationId, user_id: input.admin.userId, role: "admin",
    status: input.admin.active ? "active" : "invited", joined_at: input.admin.active ? new Date() : null,
  }).execute();

  const base = Date.now();
  for (const segment of DEFAULT_SEGMENTS) {
    const { id } = await tx.insertInto("customer_segments").values({
      organisation_id: organisationId, name: segment.name, relevant_services: segment.services, target_job_titles: segment.jobTitles,
      qualification_criteria: segment.criteria, partnership_opportunities: segment.partnership, outreach_approach: segment.outreach,
      emirates: INITIAL_COVERAGE, priority_weight: segment.priorityWeight,
    }).returning("id").executeTakeFirstOrThrow();
    const rows = (["include", "exclude"] as const).flatMap((kind) => (["en", "ar"] as const).flatMap((language) =>
      (kind === "include" ? segment.keywords : segment.excludedKeywords)[language].map((keyword, i) => ({
        organisation_id: organisationId, segment_id: id, kind, language, keyword, created_at: new Date(base + i),
      }))));
    await tx.insertInto("segment_keywords").values(rows).execute();
  }
  await tx.insertInto("provider_configurations").values((Object.keys(PROVIDER_DEFAULTS) as (keyof typeof PROVIDER_DEFAULTS)[]).map((provider) => {
    const limits = PROVIDER_DEFAULTS[provider];
    return {
      organisation_id: organisationId, provider, daily_credit_budget: limits.dailyCreditBudget,
      monthly_credit_budget: limits.monthlyCreditBudget, unit_cost_usd: limits.unitCostUsd, requests_per_minute: limits.requestsPerMinute,
    };
  })).execute();
  await tx.insertInto("scoring_rules").values({ organisation_id: organisationId, version: 1, rules: JSON.stringify(DEFAULT_SCORING_RULES), is_active: true }).execute();
  await audit(tx, { organisationId, actorId: input.admin.userId, action: "organisation.create", entityType: "organisation", entityId: organisationId });
  return organisationId;
}
