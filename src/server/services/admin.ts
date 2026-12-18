import { sql } from "kysely";
import { z } from "zod";
import { authorise, can, type Actor } from "@/server/auth/permissions";
import { accountsProblem, createAccount, passwordRule, setAccountPassword } from "@/server/auth/admin";
import { withSystem, withUser } from "@/server/db/client";
import type { DiscoveryProvider } from "@/server/db/types";
import { AppError, notFound } from "@/server/errors";
import { listProviders } from "@/server/providers/registry";
import { workerState } from "@/server/queue/redis";
import { audit } from "@/server/repositories/audit";
import { providerSpend } from "@/server/repositories/usage";

export async function listMembers(actor: Actor, activeOnly = false) {
  return withUser(actor, (tx) => tx.selectFrom("organisation_members as m").innerJoin("profiles as p", "p.id", "m.user_id")
    .select(["m.id", "m.user_id", "m.role", "m.status", "m.joined_at", "m.created_at", "p.email", "p.full_name"])
    .select((eb) => eb.selectFrom("companies as c").select((e) => e.fn.countAll<number>().as("n")).whereRef("c.owner_id", "=", "m.user_id").where("c.organisation_id", "=", actor.organisationId).where("c.merged_into_id", "is", null).as("companies"))
    .where("m.organisation_id", "=", actor.organisationId).$if(activeOnly, (q) => q.where("m.status", "=", "active"))
    .orderBy("m.created_at").execute());
}

const email = z.email("Enter a valid email address").max(254).transform((v) => v.toLowerCase());
export const memberInput = z.object({
  fullName: z.string().trim().min(2, "Enter their name").max(120), email, password: passwordRule, role: z.enum(["admin", "manager", "salesperson"]),
});
export const passwordInput = z.object({ password: passwordRule });

/**
 * Whether this organisation may set the account's password. Not for someone
 * who works in another organisation: that would let one admin sign in as
 * another organisation's member.
 */
async function ownsAccount(organisationId: string, userId: string) {
  const elsewhere = await withSystem((tx) => tx.selectFrom("organisation_members").select("id").where("user_id", "=", userId)
    .where("organisation_id", "<>", organisationId).where("status", "<>", "deactivated").executeTakeFirst());
  return !elsewhere;
}

/** Creates the account with the password the admin chose. The person can sign in at once; no email is sent. */
export async function addMember(actor: Actor, input: z.infer<typeof memberInput>) {
  authorise(actor, "members.manage");
  const problem = accountsProblem();
  if (problem) throw new AppError("unavailable", problem);
  const existing = await withUser(actor, (tx) => tx.selectFrom("organisation_members as m").innerJoin("profiles as p", "p.id", "m.user_id").select("m.status")
    .where("m.organisation_id", "=", actor.organisationId).where(sql`lower(p.email)`, "=", input.email).executeTakeFirst());
  if (existing?.status === "active") throw new AppError("conflict", "This person is already a member.");
  if (existing?.status === "deactivated") throw new AppError("conflict", "This person was deactivated. Reactivate them instead.");
  const { userId, existed } = await createAccount(input.email, input.password);
  if (existed) {
    if (!(await ownsAccount(actor.organisationId, userId))) throw new AppError("conflict", "This email already has an account in another organisation. Use a different email.");
    await setAccountPassword(userId, input.password);
  }
  await withSystem(async (tx) => {
    await tx.insertInto("profiles").values({ id: userId, email: input.email, full_name: input.fullName })
      .onConflict((c) => c.column("id").doUpdateSet({ email: input.email, full_name: input.fullName })).execute();
    await tx.insertInto("organisation_members").values({ organisation_id: actor.organisationId, user_id: userId, role: input.role, status: "active", invited_by: actor.userId, joined_at: new Date() })
      .onConflict((c) => c.columns(["organisation_id", "user_id"]).doUpdateSet({ role: input.role, status: "active", joined_at: new Date() })).execute();
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "member.add", entityType: "profile", entityId: userId, details: { role: input.role } });
  });
}

/** For a person who forgot their password. Someone still waiting from an old invitation becomes active. */
export async function setMemberPassword(actor: Actor, memberId: string, input: z.infer<typeof passwordInput>) {
  authorise(actor, "members.manage");
  const problem = accountsProblem();
  if (problem) throw new AppError("unavailable", problem);
  const member = await withUser(actor, (tx) => tx.selectFrom("organisation_members").selectAll().where("organisation_id", "=", actor.organisationId).where("id", "=", memberId).executeTakeFirst());
  if (!member) throw notFound("The member");
  if (member.status === "deactivated") throw new AppError("conflict", "Reactivate this person before setting a password.");
  if (!(await ownsAccount(actor.organisationId, member.user_id))) throw new AppError("conflict", "This person also works in another organisation, so only they can change their password.");
  await setAccountPassword(member.user_id, input.password);
  await withSystem(async (tx) => {
    if (member.status === "invited") {
      await tx.updateTable("organisation_members").set({ status: "active", joined_at: new Date() }).where("organisation_id", "=", actor.organisationId).where("id", "=", memberId).execute();
    }
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "member.password", entityType: "profile", entityId: member.user_id });
  });
}

export const memberChange = z.object({ role: z.enum(["admin", "manager", "salesperson"]).optional(), status: z.enum(["active", "deactivated"]).optional() });

export async function changeMember(actor: Actor, memberId: string, change: z.infer<typeof memberChange>) {
  authorise(actor, "members.manage");
  try {
    await withUser(actor, async (tx) => {
      const member = await tx.selectFrom("organisation_members").selectAll().where("organisation_id", "=", actor.organisationId).where("id", "=", memberId).executeTakeFirst();
      if (!member) throw notFound("The member");
      // Someone from an old invitation who never set a password stays invited until an admin sets one.
      const status = change.status === "active" && !member.joined_at ? "invited" : (change.status ?? member.status);
      await tx.updateTable("organisation_members").set({ role: change.role ?? member.role, status }).where("organisation_id", "=", actor.organisationId).where("id", "=", memberId).execute();
      if (status === "deactivated") {
        // Their work returns to the shared pool instead of staying locked.
        await tx.updateTable("companies").set({ owner_id: null }).where("organisation_id", "=", actor.organisationId).where("owner_id", "=", member.user_id).execute();
        await tx.updateTable("discovery_campaigns").set({ assigned_to: null }).where("organisation_id", "=", actor.organisationId).where("assigned_to", "=", member.user_id).execute();
      }
      await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "member.change", entityType: "profile", entityId: member.user_id, details: { from: { role: member.role, status: member.status }, to: { role: change.role ?? member.role, status } } });
    });
  } catch (error) {
    if ((error as Error).message?.includes("LAST_ADMIN")) throw new AppError("conflict", "The organisation needs at least one active admin. Make someone else an admin first.");
    throw error;
  }
}

export async function listProviderStatus(actor: Actor) {
  return withUser(actor, async (tx) => {
    const out = [];
    for (const provider of listProviders()) {
      const config = await tx.selectFrom("provider_configurations").selectAll().where("organisation_id", "=", actor.organisationId).where("provider", "=", provider.id).executeTakeFirst();
      const spend = await providerSpend(tx, actor.organisationId, provider.id);
      out.push({ id: provider.id, configurationProblem: provider.configurationProblem(), config: config ?? null, spend });
    }
    return out;
  });
}

export async function listUsage(actor: Actor) {
  return withUser(actor, (tx) => tx.selectFrom("provider_usage as u").leftJoin("discovery_campaigns as c", "c.id", "u.campaign_id")
    .leftJoin("company_research_runs as rr", "rr.id", "u.research_run_id").leftJoin("companies as rc", "rc.id", "rr.company_id")
    .select(["rc.id as research_company_id", "rc.name as research_company", "u.input_tokens", "u.output_tokens"])
    .select(["u.id", "u.provider", "u.operation", "u.status", "u.estimated_credits", "u.actual_credits", "u.counted_credits", "u.unit_cost_usd", "u.http_status", "u.error_code", "u.duration_ms", "u.created_at", "u.run_id", "c.name as campaign_name"])
    .where("u.organisation_id", "=", actor.organisationId).orderBy("u.created_at", "desc").limit(50).execute());
}

export const providerInput = z.object({
  enabled: z.boolean(),
  dailyCreditBudget: z.coerce.number().int().min(0).max(1_000_000),
  monthlyCreditBudget: z.coerce.number().int().min(0).max(10_000_000),
  unitCostUsd: z.coerce.number().min(0).max(100),
  requestsPerMinute: z.coerce.number().int().min(1).max(5000),
}).refine((v) => v.dailyCreditBudget <= v.monthlyCreditBudget, { path: ["dailyCreditBudget"], message: "The daily budget cannot be larger than the monthly budget" });

export async function saveProvider(actor: Actor, provider: DiscoveryProvider, input: z.infer<typeof providerInput>) {
  authorise(actor, "providers.manage");
  await withUser(actor, async (tx) => {
    const values = {
      enabled: input.enabled, daily_credit_budget: input.dailyCreditBudget, monthly_credit_budget: input.monthlyCreditBudget,
      unit_cost_usd: input.unitCostUsd, requests_per_minute: input.requestsPerMinute, updated_by: actor.userId,
    };
    await tx.insertInto("provider_configurations").values({ ...values, organisation_id: actor.organisationId, provider })
      .onConflict((c) => c.columns(["organisation_id", "provider"]).doUpdateSet(values)).execute();
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "provider.update", entityType: "provider_configuration", details: { provider, ...input } });
  });
}

export async function resumeProvider(actor: Actor, provider: DiscoveryProvider) {
  authorise(actor, "providers.manage");
  await withUser(actor, async (tx) => {
    await tx.updateTable("provider_configurations").set({ suspended_at: null, suspended_reason: null, updated_by: actor.userId })
      .where("organisation_id", "=", actor.organisationId).where("provider", "=", provider).execute();
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "provider.resume", entityType: "provider_configuration", details: { provider } });
  });
}

export async function systemStatus(actor: Actor) {
  const worker = await workerState();
  const jobs = await withUser(actor, (tx) => tx.selectFrom("background_jobs as j").leftJoin("profiles as p", "p.id", "j.created_by")
    .leftJoin("discovery_runs as r", "r.id", "j.run_id").leftJoin("discovery_campaigns as c", "c.id", "r.campaign_id")
    .leftJoin("company_research_runs as rr", "rr.id", "j.research_run_id").leftJoin("companies as rc", "rc.id", "rr.company_id")
    .selectAll("j").select(["p.full_name as creator_name", "p.email as creator_email", "c.name as campaign_name", "rc.id as research_company_id", "rc.name as research_company"])
    .where("j.organisation_id", "=", actor.organisationId).orderBy("j.created_at", "desc").limit(50).execute());
  return { worker, jobs };
}

export async function listAudit(actor: Actor, page: number) {
  authorise(actor, "audit.read");
  return withUser(actor, (tx) => tx.selectFrom("audit_logs as a").leftJoin("profiles as p", "p.id", "a.actor_id")
    .selectAll("a").select(["p.full_name as actor_name", "p.email as actor_email"])
    .where("a.organisation_id", "=", actor.organisationId).orderBy("a.created_at", "desc").limit(51).offset((page - 1) * 50).execute());
}

/** Everything on the Today page. Each list is something a person can act on now. */
export async function getToday(actor: Actor) {
  const org = actor.organisationId;
  const worker = await workerState();
  return withUser(actor, async (tx) => {
    const companies = tx.selectFrom("companies as c").leftJoin("customer_segments as s", "s.id", "c.segment_id")
      .select(["c.id", "c.name", "c.name_established", "c.canonical_domain", "c.created_at", "s.name as segment_name", "s.priority_weight"])
      .where("c.organisation_id", "=", org).where("c.merged_into_id", "is", null).where("c.stage", "=", "discovered");
    const ranked = <T extends typeof companies>(q: T) => q.orderBy(sql`s.priority_weight desc nulls last`).orderBy("c.created_at", "desc").limit(8).execute();
    const mine = await ranked(companies.where("c.owner_id", "=", actor.userId) as typeof companies);
    const unassigned = await ranked(companies.where("c.owner_id", "is", null) as typeof companies);
    const count = async (owner: string | null) => (await tx.selectFrom("companies").select((eb) => eb.fn.countAll<number>().as("n")).where("organisation_id", "=", org)
      .where("merged_into_id", "is", null).where("stage", "=", "discovered").where("owner_id", owner ? "=" : "is", owner).executeTakeFirstOrThrow()).n;
    // Scored companies this person can act on, best first.
    const priority = await tx.selectFrom("company_scores as cs").innerJoin("companies as c", "c.id", "cs.company_id").leftJoin("customer_segments as s", "s.id", "c.segment_id")
      .select(["c.id", "c.name", "c.name_established", "c.canonical_domain", "c.owner_id", "c.stage", "s.name as segment_name", "cs.company_fit", "cs.buying_intent", "cs.overall_priority"])
      .where("cs.organisation_id", "=", org).where("cs.is_current", "=", true).where("cs.overall_priority", ">", 0).where("c.merged_into_id", "is", null)
      .where("c.stage", "in", ["discovered", "research_pending", "qualified"]).where((eb) => eb.or([eb("c.owner_id", "=", actor.userId), eb("c.owner_id", "is", null)]))
      .orderBy("cs.overall_priority", "desc").orderBy("c.id").limit(8).execute();
    const failedResearch = await tx.selectFrom("company_research_runs as r").innerJoin("companies as c", "c.id", "r.company_id")
      .select(["r.id", "r.company_id", "r.status", "r.error_message", "c.name"]).where("r.organisation_id", "=", org).where("r.status", "in", ["failed", "partial"])
      .where("r.created_at", ">", sql<Date>`now() - interval '7 days'`)
      // Only while it is still the latest word on that company.
      .where((eb) => eb.not(eb.exists(eb.selectFrom("company_research_runs as n").select("n.id").whereRef("n.company_id", "=", "r.company_id").whereRef("n.created_at", ">", "r.created_at"))))
      .where("r.requested_by", "=", actor.userId).orderBy("r.created_at", "desc").limit(5).execute();
    const review = await tx.selectFrom("discovery_results as d").innerJoin("discovery_runs as r", "r.id", "d.run_id").leftJoin("discovery_campaigns as c", "c.id", "r.campaign_id")
      .select((eb) => ["r.id as run_id", "c.name as campaign_name", "r.created_at", eb.fn.countAll<number>().as("count")])
      .where("d.organisation_id", "=", org).where("d.decision", "=", "needs_review").groupBy(["r.id", "c.name", "r.created_at"]).orderBy("r.created_at", "desc").limit(5).execute();
    const { n: duplicates } = await tx.selectFrom("company_duplicate_candidates").select((eb) => eb.fn.countAll<number>().as("n"))
      .where("organisation_id", "=", org).where("status", "=", "pending").executeTakeFirstOrThrow();
    const failed = await tx.selectFrom("discovery_runs as r").leftJoin("discovery_campaigns as c", "c.id", "r.campaign_id")
      .select(["r.id", "r.kind", "r.status", "r.error_message", "r.created_at", "c.name as campaign_name"])
      .where("r.organisation_id", "=", org).where("r.status", "in", ["failed", "partial"]).where("r.created_at", ">", sql<Date>`now() - interval '7 days'`)
      .$if(!can(actor, "jobs.manage_any"), (q) => q.where("r.requested_by", "=", actor.userId)).orderBy("r.created_at", "desc").limit(5).execute();
    const providers = await tx.selectFrom("provider_configurations").select(["provider", "suspended_reason"]).where("organisation_id", "=", org).where("suspended_at", "is not", null).execute();
    const { n: total } = await tx.selectFrom("companies").select((eb) => eb.fn.countAll<number>().as("n")).where("organisation_id", "=", org).executeTakeFirstOrThrow();
    return {
      worker, priority, failedResearch, mine, unassigned, mineCount: await count(actor.userId), unassignedCount: await count(null), review, duplicates, failed, suspended: providers, isEmpty: total === 0,
      configurationProblems: listProviders().flatMap((p) => { const problem = p.configurationProblem(); return problem ? [{ provider: p.id, problem }] : []; }),
    };
  });
}
