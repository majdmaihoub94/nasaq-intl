import { sql, type SqlBool } from "kysely";
import { z } from "zod";
import { normaliseEmail, normaliseName, normalisePhone, normaliseUrl } from "@/domain/companies/normalise";
import { EMIRATES } from "@/domain/geography";
import { STAGE_LABELS } from "@/domain/labels";
import { needsReason, PIPELINE, type Stage } from "@/domain/pipeline";
import { intelligenceSchema } from "@/domain/research/advice";
import { scoreBreakdownSchema } from "@/domain/scoring";
import { authorise, can, type Actor } from "@/server/auth/permissions";
import { withUser, type Tx } from "@/server/db/client";
import { AppError, isUniqueViolation, notFound } from "@/server/errors";
import { audit, recordActivity } from "@/server/repositories/audit";
import { rescoreCompany } from "./scoring";

export const PAGE_SIZE = 50;

export const companyFilters = z.object({
  q: z.string().trim().max(100).catch(""),
  segment: z.union([z.uuid(), z.literal("none")]).nullable().catch(null),
  emirate: z.enum([...EMIRATES, "none"]).nullable().catch(null),
  stage: z.enum(Object.keys(STAGE_LABELS) as [keyof typeof STAGE_LABELS]).nullable().catch(null),
  owner: z.union([z.uuid(), z.literal("none"), z.literal("me")]).nullable().catch(null),
  origin: z.enum(["tavily", "url_import", "csv_import", "manual", "website", "public_web"]).nullable().catch(null),
  /** At least this many points. */
  fit: z.coerce.number().int().min(1).max(100).nullable().catch(null),
  intent: z.coerce.number().int().min(1).max(100).nullable().catch(null),
  readiness: z.coerce.number().int().min(1).max(100).nullable().catch(null),
  research: z.enum(["none", "done", "active", "stale"]).nullable().catch(null),
  sort: z.enum(["newest", "oldest", "name", "updated", "priority"]).catch("newest"),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});
export type CompanyFilters = z.infer<typeof companyFilters>;

export async function listCompanies(actor: Actor, filters: CompanyFilters) {
  return withUser(actor, async (tx) => {
    let query = tx.selectFrom("companies as c").where("c.organisation_id", "=", actor.organisationId).where("c.merged_into_id", "is", null);
    if (filters.q) {
      const like = `%${filters.q.toLowerCase().replace(/[\\%_]/g, "\\$&")}%`;
      const name = `%${normaliseName(filters.q).replace(/[\\%_]/g, "\\$&")}%`;
      query = query.where((eb) => eb.or([
        eb(sql`lower(c.name)`, "like", like), eb("c.name_normalised", "like", name), eb("c.canonical_domain", "like", like), eb("c.phone", "like", like),
      ]));
    }
    if (filters.segment === "none") query = query.where("c.segment_id", "is", null);
    else if (filters.segment) query = query.where("c.segment_id", "=", filters.segment);
    if (filters.stage) query = query.where("c.stage", "=", filters.stage);
    if (filters.owner === "none") query = query.where("c.owner_id", "is", null);
    else if (filters.owner) query = query.where("c.owner_id", "=", filters.owner === "me" ? actor.userId : filters.owner);
    if (filters.emirate) {
      const emirate = filters.emirate;
      query = query.where((eb) => {
        const located = eb.exists(eb.selectFrom("company_locations as l").select("l.id").whereRef("l.company_id", "=", "c.id")
          .$if(emirate !== "none", (q) => q.where("l.emirate", "=", emirate as Exclude<typeof emirate, "none">)).$if(emirate === "none", (q) => q.where("l.emirate", "is not", null)));
        return emirate === "none" ? eb.not(located) : located;
      });
    }
    if (filters.origin) {
      const origin = filters.origin;
      query = query.where((eb) => eb.exists(eb.selectFrom("company_sources as s").select("s.id").whereRef("s.company_id", "=", "c.id").where("s.origin", "=", origin)));
    }
    const points = { fit: "company_fit", intent: "buying_intent", readiness: "contact_readiness" } as const;
    for (const key of Object.keys(points) as (keyof typeof points)[]) {
      const least = filters[key];
      if (least) query = query.where((eb) => eb.exists(eb.selectFrom("company_scores as cs").select("cs.id").whereRef("cs.company_id", "=", "c.id").where("cs.is_current", "=", true).where(`cs.${points[key]}`, ">=", least)));
    }
    if (filters.research === "active") {
      query = query.where((eb) => eb.exists(eb.selectFrom("company_research_runs as rr").select("rr.id").whereRef("rr.company_id", "=", "c.id").where("rr.status", "in", ["queued", "running"])));
    } else if (filters.research) query = query.where("c.researched_at", filters.research === "none" ? "is" : "is not", null);
    if (filters.research === "stale") query = query.where(sql<SqlBool>`c.researched_at < now() - interval '90 days'`);
    const { total } = await query.select((eb) => eb.fn.countAll<number>().as("total")).executeTakeFirstOrThrow();
    const order = { newest: sql`c.created_at desc`, oldest: sql`c.created_at asc`, name: sql`c.name_normalised asc`, updated: sql`c.updated_at desc`, priority: sql`cs.overall_priority desc nulls last` }[filters.sort];
    const rows = await query
      .leftJoin("customer_segments as s", "s.id", "c.segment_id").leftJoin("profiles as p", "p.id", "c.owner_id")
      .leftJoin("company_scores as cs", (join) => join.onRef("cs.company_id", "=", "c.id").on("cs.is_current", "=", true))
      .select(["cs.company_fit", "cs.buying_intent", "cs.contact_readiness", "cs.overall_priority", "cs.evidence_coverage"])
      .select(["c.id", "c.name", "c.name_established", "c.canonical_domain", "c.phone", "c.stage", "c.created_at", "c.owner_id", "s.name as segment_name", "p.full_name as owner_name", "p.email as owner_email"])
      .select((eb) => [
        eb.selectFrom("company_locations as l").select(sql<string[] | null>`array_agg(distinct l.emirate::text) filter (where l.emirate is not null)`.as("e")).whereRef("l.company_id", "=", "c.id").as("emirates"),
        eb.selectFrom("company_sources as s2").select(sql<string[] | null>`array_agg(distinct s2.origin::text)`.as("o")).whereRef("s2.company_id", "=", "c.id").as("origins"),
        sql<boolean>`exists (select 1 from company_duplicate_candidates d where d.status = 'pending' and c.id in (d.company_a_id, d.company_b_id))`.as("has_duplicate"),
      ])
      .orderBy(order).orderBy("c.id").limit(PAGE_SIZE).offset((filters.page - 1) * PAGE_SIZE).execute();
    return { rows, total };
  });
}

export async function getCompany(actor: Actor, id: string) {
  return withUser(actor, async (tx) => {
    const org = actor.organisationId;
    const company = await tx.selectFrom("companies as c").leftJoin("customer_segments as s", "s.id", "c.segment_id").leftJoin("profiles as p", "p.id", "c.owner_id")
      .selectAll("c").select(["s.name as segment_name", "s.relevant_services", "s.target_job_titles", "s.partnership_opportunities", "s.outreach_approach", "p.full_name as owner_name", "p.email as owner_email"])
      .where("c.organisation_id", "=", org).where("c.id", "=", id).executeTakeFirst();
    if (!company) return null;
    const locations = await tx.selectFrom("company_locations").selectAll().where("organisation_id", "=", org).where("company_id", "=", id).orderBy("created_at").execute();
    const sources = await tx.selectFrom("company_sources").selectAll().where("organisation_id", "=", org).where("company_id", "=", id).orderBy("retrieved_at", "desc").limit(50).execute();
    const evidence = await tx.selectFrom("company_evidence as e").leftJoin("profiles as p", "p.id", "e.verified_by").selectAll("e")
      .select(["p.full_name as verifier_name", "p.email as verifier_email"])
      .where("e.organisation_id", "=", org).where("e.company_id", "=", id).where("e.superseded_at", "is", null).orderBy("e.field").orderBy("e.retrieved_at", "desc").limit(200).execute();
    const activities = await tx.selectFrom("activities as a").leftJoin("profiles as p", "p.id", "a.actor_id")
      .select(["a.id", "a.summary", "a.occurred_at", "p.full_name as actor_name", "p.email as actor_email"])
      .where("a.organisation_id", "=", org).where("a.company_id", "=", id).orderBy("a.occurred_at", "desc").limit(50).execute();
    const duplicates = await duplicateQuery(tx, org).where((eb) => eb.or([eb("d.company_a_id", "=", id), eb("d.company_b_id", "=", id)])).execute();
    const scored = await tx.selectFrom("company_scores as cs").innerJoin("scoring_rules as r", "r.id", "cs.scoring_rule_id").selectAll("cs").select("r.version as rule_version")
      .where("cs.organisation_id", "=", org).where("cs.company_id", "=", id).where("cs.is_current", "=", true).executeTakeFirst();
    const advised = await tx.selectFrom("company_intelligence").selectAll().where("organisation_id", "=", org).where("company_id", "=", id).orderBy("created_at", "desc").limit(1).executeTakeFirst();
    return {
      company, locations, sources, evidence, activities, duplicates,
      score: scored ? { ...scored, breakdown: scoreBreakdownSchema.parse(scored.breakdown) } : null,
      intelligence: advised ? { ...advised, content: intelligenceSchema.parse(advised.content) } : null,
    };
  });
}

/** Takes the company if this person may change it, with a reason when they may not. */
export async function requireEditable(tx: Tx, actor: Actor, id: string) {
  const company = await tx.selectFrom("companies").selectAll().where("organisation_id", "=", actor.organisationId).where("id", "=", id)
    .where("merged_into_id", "is", null).executeTakeFirst();
  if (!company) throw notFound("The company");
  if (!canEditCompany(actor, company)) throw new AppError("forbidden", "This company belongs to a colleague. Ask a manager to reassign it.");
  return company;
}

export const canEditCompany = (actor: Actor, company: { owner_id: string | null }) =>
  can(actor, "companies.edit_any") || company.owner_id === null || company.owner_id === actor.userId;

/**
 * Takes the company for contact work: finding people, drafting, recording
 * outreach and tasks. Whoever does that work owns the company, so a colleague
 * always sees who is working it. An unowned company is claimed in the same
 * transaction; if a colleague claims it first, this fails.
 */
export async function requireWorkable(tx: Tx, actor: Actor, id: string) {
  const company = await tx.selectFrom("companies as c").leftJoin("profiles as p", "p.id", "c.owner_id").selectAll("c").select(["p.full_name as owner_name", "p.email as owner_email"])
    .where("c.organisation_id", "=", actor.organisationId).where("c.id", "=", id).where("c.merged_into_id", "is", null).executeTakeFirst();
  if (!company) throw notFound("The company");
  if (company.owner_id === actor.userId || (company.owner_id && can(actor, "companies.edit_any"))) return company;
  if (company.owner_id) throw new AppError("forbidden", `${company.owner_name ?? company.owner_email} is working this company. Ask a manager to reassign it.`);
  const claimed = await tx.updateTable("companies").set({ owner_id: actor.userId }).where("organisation_id", "=", actor.organisationId).where("id", "=", id)
    .where("owner_id", "is", null).returning("id").executeTakeFirst();
  if (!claimed) throw new AppError("conflict", "A colleague has just taken this company.");
  await recordActivity(tx, { organisationId: actor.organisationId, companyId: id, actorId: actor.userId, type: "assigned", summary: "Took this company to work it" });
  await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "company.claim", entityType: "company", entityId: id });
  return { ...company, owner_id: actor.userId, owner_name: actor.name, owner_email: actor.email };
}

/** Moves a company to a stage and records the move. The caller has checked the person may. */
export async function moveStage(tx: Tx, actor: Actor, company: { id: string; stage: Stage }, to: Stage, reason: string | null, why?: string) {
  await tx.updateTable("companies").set({ stage: to, stage_reason: needsReason(to) ? reason : null }).where("organisation_id", "=", actor.organisationId).where("id", "=", company.id).execute();
  await tx.insertInto("company_stage_history").values({ organisation_id: actor.organisationId, company_id: company.id, from_stage: company.stage, to_stage: to, reason: needsReason(to) ? reason : why ?? null, changed_by: actor.userId }).execute();
  const label = to === "disqualified" ? "Not suitable" : STAGE_LABELS[to];
  await recordActivity(tx, { organisationId: actor.organisationId, companyId: company.id, actorId: actor.userId, type: "stage", summary: `Moved to ${label}${needsReason(to) && reason ? `: ${reason}` : why ? ` (${why})` : ""}` });
}

const blank = (max: number) => z.string().trim().max(max).transform((v) => v || null);
export const companyInput = z.object({
  name: z.string().trim().min(1, "Enter a name").max(200),
  website: blank(2048).refine((v) => !v || normaliseUrl(v)?.domain, "Enter the company's own website address"),
  phone: blank(60).refine((v) => !v || normalisePhone(v), "Enter a valid phone number"),
  email: blank(254).refine((v) => !v || normaliseEmail(v), "Enter a valid email address"),
  description: blank(2000),
  segmentId: z.uuid().nullable(),
  emirate: z.enum(EMIRATES).nullable(),
});

export async function updateCompany(actor: Actor, id: string, input: z.infer<typeof companyInput>) {
  await withUser(actor, async (tx) => {
    const before = await requireEditable(tx, actor, id);
    const link = input.website ? normaliseUrl(input.website) : null;
    const phone = input.phone ? normalisePhone(input.phone) : null;
    const email = input.email ? normaliseEmail(input.email) : null;
    try {
      await tx.updateTable("companies").set({
        name: input.name, name_normalised: normaliseName(input.name),
        // Saving the form with the domain still standing in for a name does not make it one.
        name_established: before.name_established || input.name !== before.name,
        canonical_domain: link?.domain ?? null, website_url: link?.url ?? null, phone, email, description: input.description, segment_id: input.segmentId,
      }).where("organisation_id", "=", actor.organisationId).where("id", "=", id).execute();
      if (link?.domain && link.domain !== before.canonical_domain) {
        await tx.insertInto("company_identifiers").values({ organisation_id: actor.organisationId, company_id: id, kind: "domain", value: link.domain }).onConflict((c) => c.columns(["company_id", "kind", "issuer", "value"]).doNothing()).execute();
      }
    } catch (error) {
      if (isUniqueViolation(error)) throw new AppError("conflict", "Another company already uses this website. Open that company, or review them as duplicates.");
      throw error;
    }
    if (phone && phone !== before.phone) {
      await tx.insertInto("company_identifiers").values({ organisation_id: actor.organisationId, company_id: id, kind: "phone", value: phone, is_verified: true }).onConflict((c) => c.doNothing()).execute();
    }
    const changes: [string, string | null, string | null][] = [
      ["name", before.name, input.name], ["website", before.website_url, link?.url ?? null], ["phone", before.phone, phone],
      ["email", before.email, email], ["description", before.description, input.description],
    ];
    if (input.emirate) {
      const added = await tx.insertInto("company_locations").values({ organisation_id: actor.organisationId, company_id: id, emirate: input.emirate })
        .onConflict((c) => c.doNothing()).returning("id").executeTakeFirst();
      if (added) changes.push(["emirate", null, input.emirate]);
    }
    const changed = changes.filter(([, from, to]) => from !== to);
    const segmentChanged = before.segment_id !== input.segmentId;
    if (!changed.length && !segmentChanged) return;
    const stated = changed.filter((c): c is [string, string | null, string] => c[2] !== null);
    if (stated.length) {
      const source = await tx.insertInto("company_sources").values({ organisation_id: actor.organisationId, company_id: id, origin: "manual", source_note: `Entered by ${actor.name ?? actor.email}` })
        .onConflict((c) => c.doNothing()).returning("id").executeTakeFirst()
        ?? await tx.selectFrom("company_sources").select("id").where("organisation_id", "=", actor.organisationId).where("company_id", "=", id).where("origin", "=", "manual").executeTakeFirstOrThrow();
      await tx.insertInto("company_evidence").values(stated.map(([field, , value]) => ({
        organisation_id: actor.organisationId, company_id: id, source_id: source.id, field, value, origin: "manual" as const,
        confidence: "high" as const, verification: "verified" as const, verified_by: actor.userId, verified_at: new Date(),
      }))).execute();
    }
    if (segmentChanged) {
      // How well it fits was judged against the old segment, so that part is unknown again.
      await tx.updateTable("company_evidence").set({ factor: null, strength: null }).where("organisation_id", "=", actor.organisationId).where("company_id", "=", id)
        .where("factor", "=", "customer_segment").where("origin", "in", ["website", "public_web"]).execute();
    }
    await rescoreCompany(tx, actor.organisationId, id);
    const fields = [...changed.map(([f]) => f), ...(segmentChanged ? ["segment"] : [])];
    await recordActivity(tx, { organisationId: actor.organisationId, companyId: id, actorId: actor.userId, type: "edited", summary: `Updated ${fields.join(", ")}` });
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "company.update", entityType: "company", entityId: id, details: { fields } });
  });
}

export const stageInput = z.object({ stage: z.enum(PIPELINE), reason: blank(300) })
  .superRefine((v, ctx) => {
    if (needsReason(v.stage) && !v.reason) ctx.addIssue({ code: "custom", path: ["reason"], message: v.stage === "lost" ? "Say why the deal was lost" : "Say why this company is not suitable" });
  });
/** Stages before anyone works the company. Any other stage means someone is working it. */
const UNWORKED: readonly Stage[] = ["discovered", "research_pending", "qualified", "disqualified"];

export async function setCompanyStage(actor: Actor, id: string, input: z.infer<typeof stageInput>) {
  await withUser(actor, async (tx) => {
    const company = UNWORKED.includes(input.stage) ? await requireEditable(tx, actor, id) : await requireWorkable(tx, actor, id);
    if (company.stage === input.stage && (company.stage_reason ?? null) === (needsReason(input.stage) ? input.reason : null)) return;
    await moveStage(tx, actor, company, input.stage, input.reason);
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "company.stage", entityType: "company", entityId: id, details: { from: company.stage, to: input.stage } });
  });
}

export async function claimCompany(actor: Actor, id: string) {
  authorise(actor, "companies.claim");
  await withUser(actor, async (tx) => {
    // The condition is part of the update, so only one of two people claiming at once succeeds.
    const claimed = await tx.updateTable("companies").set({ owner_id: actor.userId }).where("organisation_id", "=", actor.organisationId).where("id", "=", id)
      .where("owner_id", "is", null).where("merged_into_id", "is", null).returning("id").executeTakeFirst();
    if (!claimed) throw new AppError("conflict", "A colleague has already taken this company.");
    await recordActivity(tx, { organisationId: actor.organisationId, companyId: id, actorId: actor.userId, type: "assigned", summary: "Claimed this company" });
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "company.claim", entityType: "company", entityId: id });
  });
}

export async function assignCompanies(actor: Actor, ids: string[], ownerId: string | null): Promise<number> {
  authorise(actor, "companies.assign");
  return withUser(actor, async (tx) => {
    let name = "nobody";
    if (ownerId) {
      const member = await tx.selectFrom("organisation_members as m").innerJoin("profiles as p", "p.id", "m.user_id").select(["p.full_name", "p.email"])
        .where("m.organisation_id", "=", actor.organisationId).where("m.user_id", "=", ownerId).where("m.status", "=", "active").executeTakeFirst();
      if (!member) throw new AppError("invalid", "The selected salesperson is not an active member.");
      name = member.full_name ?? member.email;
    }
    const updated = await tx.updateTable("companies").set({ owner_id: ownerId }).where("organisation_id", "=", actor.organisationId).where("id", "in", ids)
      .where("merged_into_id", "is", null).where(sql<SqlBool>`owner_id is distinct from ${ownerId}::uuid`).returning("id").execute();
    for (const { id } of updated) {
      await recordActivity(tx, { organisationId: actor.organisationId, companyId: id, actorId: actor.userId, type: "assigned", summary: `Assigned to ${name}` });
    }
    if (updated.length) await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "company.assign", entityType: "company", details: { ownerId, companyIds: updated.map((u) => u.id) } });
    return updated.length;
  });
}

export async function deleteCompany(actor: Actor, id: string) {
  authorise(actor, "companies.delete");
  await withUser(actor, async (tx) => {
    const deleted = await tx.deleteFrom("companies").where("organisation_id", "=", actor.organisationId).where("id", "=", id).returning("id").executeTakeFirst();
    if (!deleted) throw notFound("The company");
    // No name in the log, so the deletion does not leave the data behind.
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "company.delete", entityType: "company", entityId: id });
  });
}

const duplicateQuery = (tx: Tx, organisationId: string) => tx.selectFrom("company_duplicate_candidates as d")
  .innerJoin("companies as a", "a.id", "d.company_a_id").innerJoin("companies as b", "b.id", "d.company_b_id")
  .select([
    "d.id", "d.similarity", "d.reasons", "d.created_at",
    "a.id as a_id", "a.name as a_name", "a.canonical_domain as a_domain", "a.phone as a_phone", "a.email as a_email", "a.created_at as a_created",
    "b.id as b_id", "b.name as b_name", "b.canonical_domain as b_domain", "b.phone as b_phone", "b.email as b_email", "b.created_at as b_created",
  ])
  .where("d.organisation_id", "=", organisationId).where("d.status", "=", "pending").where("a.merged_into_id", "is", null).where("b.merged_into_id", "is", null);

export async function listDuplicates(actor: Actor) {
  return withUser(actor, (tx) => duplicateQuery(tx, actor.organisationId).orderBy("d.similarity", "desc").orderBy("d.created_at").limit(100).execute());
}

export async function dismissDuplicate(actor: Actor, candidateId: string) {
  authorise(actor, "duplicates.resolve");
  await withUser(actor, async (tx) => {
    const row = await tx.updateTable("company_duplicate_candidates").set({ status: "not_duplicate", reviewed_by: actor.userId, reviewed_at: new Date() })
      .where("organisation_id", "=", actor.organisationId).where("id", "=", candidateId).where("status", "=", "pending").returning("id").executeTakeFirst();
    if (!row) throw new AppError("conflict", "Someone has already reviewed this pair.");
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "duplicate.dismiss", entityType: "company_duplicate_candidate", entityId: candidateId });
  });
}

/**
 * Tables that mergeCompanies moves. An integration test fails when a table
 * with a company_id is in neither this list nor the not-yet-written one.
 */
export const MERGED_TABLES = [
  "company_identifiers", "company_locations", "company_sources", "company_evidence", "discovery_results", "activities", "company_research_runs", "company_research_pages", "company_scores",
  "company_intelligence", "contacts", "contact_searches", "outreach_drafts", "outreach_history", "tasks", "company_stage_history",
] as const;

/** Moves everything to the company being kept. The other row stays as a pointer. */
export async function mergeCompanies(actor: Actor, candidateId: string, keepId: string) {
  authorise(actor, "duplicates.resolve");
  await withUser(actor, async (tx) => {
    const org = actor.organisationId;
    await sql`select pg_advisory_xact_lock(hashtextextended(${`companies:${org}`}, 0))`.execute(tx);
    const pair = await tx.selectFrom("company_duplicate_candidates").selectAll().where("organisation_id", "=", org).where("id", "=", candidateId).where("status", "=", "pending").forUpdate().executeTakeFirst();
    if (!pair) throw new AppError("conflict", "Someone has already reviewed this pair.");
    if (keepId !== pair.company_a_id && keepId !== pair.company_b_id) throw new AppError("invalid", "Choose one of the two companies to keep.");
    const dropId = keepId === pair.company_a_id ? pair.company_b_id : pair.company_a_id;
    const companies = await tx.selectFrom("companies").selectAll().where("organisation_id", "=", org).where("id", "in", [keepId, dropId]).where("merged_into_id", "is", null).forUpdate().execute();
    const keep = companies.find((c) => c.id === keepId);
    const drop = companies.find((c) => c.id === dropId);
    if (!keep || !drop) throw new AppError("conflict", "One of these companies has already been merged.");

    const researching = await tx.selectFrom("company_research_runs").select("id").where("organisation_id", "=", org).where("company_id", "in", [keepId, dropId]).where("status", "in", ["queued", "running"]).executeTakeFirst();
    if (researching) throw new AppError("conflict", "One of these companies is being researched. Wait for that to finish, then merge them.");
    const searching = await tx.selectFrom("contact_searches").select("id").where("organisation_id", "=", org).where("company_id", "in", [keepId, dropId]).where("status", "in", ["queued", "running"]).executeTakeFirst();
    if (searching) throw new AppError("conflict", "Contacts are being searched for at one of these companies. Wait for that to finish, then merge them.");

    // The same person at both: their records follow the kept contact.
    const twins = await tx.selectFrom("contacts as d").innerJoin("contacts as k", (j) => j.on("k.company_id", "=", keepId).on(sql<boolean>`lower(k.email) = lower(d.email)`))
      .select(["d.id as drop", "k.id as keep"]).where("d.organisation_id", "=", org).where("d.company_id", "=", dropId).execute();
    for (const twin of twins) {
      for (const table of ["outreach_drafts", "outreach_history", "tasks", "contact_sources"] as const) {
        await tx.updateTable(table).set({ contact_id: twin.keep }).where("organisation_id", "=", org).where("contact_id", "=", twin.drop).execute();
      }
      await tx.deleteFrom("contacts").where("organisation_id", "=", org).where("id", "=", twin.drop).execute();
    }

    // Only the kept company has a current score. Its advice is numbered after what is already there.
    await tx.updateTable("company_scores").set({ is_current: false }).where("organisation_id", "=", org).where("company_id", "=", dropId).where("is_current", "=", true).execute();
    await sql`update company_intelligence set version = version + (select coalesce(max(version), 0) from company_intelligence where organisation_id = ${org} and company_id in (${keepId}, ${dropId}))
      where organisation_id = ${org} and company_id = ${dropId}`.execute(tx);

    // Drop what the kept company already has, then move the rest.
    await sql`delete from company_identifiers d using company_identifiers k
      where d.organisation_id = ${org} and d.company_id = ${dropId} and k.company_id = ${keepId} and k.kind = d.kind and k.issuer = d.issuer and k.value = d.value`.execute(tx);
    await sql`delete from company_locations d using company_locations k
      where d.organisation_id = ${org} and d.company_id = ${dropId} and k.company_id = ${keepId} and k.emirate is not distinct from d.emirate
        and lower(coalesce(k.city, '')) = lower(coalesce(d.city, '')) and lower(coalesce(k.district, '')) = lower(coalesce(d.district, ''))
        and lower(coalesce(k.address, '')) = lower(coalesce(d.address, ''))`.execute(tx);
    // Both may come from one file. Their evidence then shares the kept source.
    const sameSource = sql`d.organisation_id = ${org} and d.company_id = ${dropId} and k.company_id = ${keepId} and k.origin = d.origin
      and k.run_id is not distinct from d.run_id and k.source_url is not distinct from d.source_url`;
    await sql`update company_evidence e set source_id = k.id from company_sources d, company_sources k where e.source_id = d.id and ${sameSource}`.execute(tx);
    await sql`delete from company_sources d using company_sources k where ${sameSource}`.execute(tx);
    for (const table of MERGED_TABLES) {
      await sql`update ${sql.table(table)} set company_id = ${keepId} where organisation_id = ${org} and company_id = ${dropId}`.execute(tx);
    }

    await tx.updateTable("companies").set({ merged_into_id: keepId }).where("organisation_id", "=", org).where("id", "=", dropId).execute();
    const takeName = !keep.name_established && drop.name_established;
    await tx.updateTable("companies").set({
      ...(takeName ? { name: drop.name, name_normalised: drop.name_normalised, name_established: true } : {}),
      canonical_domain: keep.canonical_domain ?? drop.canonical_domain, website_url: keep.website_url ?? drop.website_url, phone: keep.phone ?? drop.phone,
      email: keep.email ?? drop.email, description: keep.description ?? drop.description, segment_id: keep.segment_id ?? drop.segment_id, owner_id: keep.owner_id ?? drop.owner_id,
      researched_at: sql`greatest(researched_at, (select d.researched_at from companies d where d.id = ${dropId} and d.organisation_id = ${org}))`,
    }).where("organisation_id", "=", org).where("id", "=", keepId).execute();

    await rescoreCompany(tx, org, keepId);

    // Other open questions about the dropped company now concern the kept one.
    const others = await tx.selectFrom("company_duplicate_candidates").selectAll().where("organisation_id", "=", org).where("status", "=", "pending").where("id", "<>", candidateId)
      .where((eb) => eb.or([eb("company_a_id", "=", dropId), eb("company_b_id", "=", dropId)])).execute();
    for (const other of others) {
      const third = other.company_a_id === dropId ? other.company_b_id : other.company_a_id;
      if (third === keepId) continue;
      const [a, b] = [keepId, third].sort() as [string, string];
      await tx.insertInto("company_duplicate_candidates").values({ organisation_id: org, company_a_id: a, company_b_id: b, similarity: other.similarity, reasons: other.reasons })
        .onConflict((c) => c.columns(["company_a_id", "company_b_id"]).doNothing()).execute();
    }
    await tx.updateTable("company_duplicate_candidates").set({ status: "merged", reviewed_by: actor.userId, reviewed_at: new Date() })
      .where("organisation_id", "=", org).where("id", "in", [candidateId, ...others.map((o) => o.id)]).execute();
    await recordActivity(tx, { organisationId: org, companyId: keepId, actorId: actor.userId, type: "merged", summary: `Merged with ${drop.name}` });
    await audit(tx, { organisationId: org, actorId: actor.userId, action: "company.merge", entityType: "company", entityId: keepId, details: { mergedCompanyId: dropId } });
  });
}
