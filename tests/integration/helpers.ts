import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import { inject } from "vitest";
import type { Actor } from "@/server/auth/permissions";
import { closeDatabase, withSystem } from "@/server/db/client";
import type { MemberRole } from "@/server/db/types";
import { resetEnvForTests } from "@/server/env";
import { closeQueues } from "@/server/queue/dispatch";
import { closeProducerRedis } from "@/server/queue/redis";
import { campaignInput, saveCampaign, type CampaignInput } from "@/server/services/campaigns";
import { ingestCompany, type CompanyCandidate } from "@/server/services/ingestion";
import { createOrganisation } from "@/server/services/setup";

export function useServices(extra: Record<string, string> = {}) {
  Object.assign(process.env, {
    DATABASE_URL: inject("databaseUrl"), DATABASE_SSL: "disable", REDIS_URL: inject("redisUrl"), QUEUE_PREFIX: `t-${randomUUID().slice(0, 8)}`, TAVILY_API_KEY: "test-key", ...extra,
  });
  resetEnvForTests();
}

export async function closeServices() {
  await closeQueues();
  await closeProducerRedis();
  await closeDatabase();
}

async function person(organisationId: string | null, role: MemberRole, status: "active" | "invited" = "active"): Promise<{ userId: string; email: string }> {
  const userId = randomUUID();
  const email = `${role}-${userId.slice(0, 8)}@example.test`;
  await withSystem(async (tx) => {
    await sql`insert into auth.users (id, email) values (${userId}, ${email})`.execute(tx);
    if (!organisationId) return;
    await tx.insertInto("profiles").values({ id: userId, email }).execute();
    await tx.insertInto("organisation_members").values({ organisation_id: organisationId, user_id: userId, role, status, joined_at: status === "active" ? new Date() : null }).execute();
  });
  return { userId, email };
}

export async function makeOrganisation() {
  const first = await person(null, "admin");
  const organisationId = await withSystem((tx) => createOrganisation(tx, { name: `Org ${randomUUID().slice(0, 8)}`, admin: { ...first, active: true } }));
  const actor = (p: { userId: string; email: string }, role: MemberRole): Actor => ({ ...p, organisationId, role, name: null });
  const segmentId = await withSystem(async (tx) => (await tx.selectFrom("customer_segments").select("id").where("organisation_id", "=", organisationId).orderBy("priority_weight", "desc").orderBy("name").limit(1).executeTakeFirstOrThrow()).id);
  return {
    organisationId, segmentId, admin: actor(first, "admin"), manager: actor(await person(organisationId, "manager"), "manager"),
    sales: actor(await person(organisationId, "salesperson"), "salesperson"), sales2: actor(await person(organisationId, "salesperson"), "salesperson"),
  };
}
export type Organisation = Awaited<ReturnType<typeof makeOrganisation>>;

export const campaignValues = (org: Organisation, over: Partial<CampaignInput> = {}): CampaignInput => campaignInput.parse({
  name: "Test campaign", segmentId: org.segmentId, emirates: ["dubai"], city: "", district: "", languages: ["en"], extraKeywords: [], excludedKeywords: [],
  maxResults: 50, maxQueries: 2, researchDepth: "basic", dailyCreditBudget: 25, frequency: "manual", assignedTo: null, ...over,
});
export const makeCampaign = (org: Organisation, over: Partial<CampaignInput> = {}, actor = org.admin) => saveCampaign(actor, null, campaignValues(org, over));

export const candidate = (over: Partial<CompanyCandidate>): CompanyCandidate => ({
  name: null, domain: null, websiteUrl: over.domain ? `https://${over.domain}/` : null, phone: null, email: null, description: null, licensedId: null, segmentId: null, ownerId: null, locations: [], ...over,
});
export const ingest = (org: Organisation, over: Partial<CompanyCandidate>, sourceUrl: string | null = null) => withSystem((tx) => ingestCompany(tx, { organisationId: org.organisationId, actorId: null }, candidate(over), {
  origin: "csv_import", runId: null, sourceUrl: sourceUrl ?? `https://source.example/${randomUUID()}`, sourceNote: "Test", licenceNote: null, exportAllowed: false, retrievedAt: new Date(), supportingText: null, confidence: "medium",
}));
