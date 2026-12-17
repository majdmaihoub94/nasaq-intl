import { sql } from "kysely";
import { z } from "zod";
import { normaliseEmail, normalisePhone } from "@/domain/companies/normalise";
import { contactKeys, normaliseLinkedin, type EmailCheck, type EmailOrigin, type EmailStatus } from "@/domain/contacts";
import { advance } from "@/domain/pipeline";
import { authorise, type Actor } from "@/server/auth/permissions";
import { withUser, type Tx } from "@/server/db/client";
import type { ContactOrigin } from "@/server/db/types";
import { AppError, isUniqueViolation, notFound } from "@/server/errors";
import { apollo } from "@/server/providers/contacts/apollo";
import { hunter } from "@/server/providers/contacts/hunter";
import { audit, recordActivity } from "@/server/repositories/audit";
import { insertJob } from "@/server/repositories/jobs";
import { moveStage, requireWorkable } from "./companies";
import { markDispatched } from "./runs";
import { rescoreCompany } from "./scoring";
import { suppressContact } from "./suppression";

const blank = (max: number) => z.string().trim().max(max).transform((v) => v || null);
export const LAWFUL_BASES = ["not_assessed", "legitimate_interest", "consent", "existing_relationship"] as const;

export const contactInput = z.object({
  fullName: blank(200),
  jobTitle: blank(200),
  email: blank(254).refine((v) => !v || normaliseEmail(v), "Enter a valid email address"),
  phone: blank(60).refine((v) => !v || normalisePhone(v), "Enter a valid phone number"),
  linkedinUrl: blank(300).refine((v) => !v || normaliseLinkedin(v), "Enter a LinkedIn profile address, such as linkedin.com/in/name"),
  roleConfirmed: z.boolean(),
  lawfulBasis: z.enum(LAWFUL_BASES),
  lawfulBasisNote: blank(300),
  notes: blank(1000),
}).refine((v) => v.fullName || v.email || v.phone || v.linkedinUrl, { path: ["fullName"], message: "Enter at least a name, an email, a phone number or a profile" })
  .refine((v) => v.lawfulBasis === "not_assessed" || v.lawfulBasisNote, { path: ["lawfulBasisNote"], message: "Say briefly why this basis applies" });
export type ContactInput = z.infer<typeof contactInput>;

/** People at a company, with what stands in the way of contacting each. */
export async function listCompanyContacts(tx: Tx, organisationId: string, companyId: string) {
  return tx.selectFrom("contacts as c").leftJoin("profiles as p", "p.id", "c.lawful_basis_set_by")
    .select(["c.id", "c.full_name", "c.job_title", "c.role_state", "c.email", "c.email_status", "c.email_origin", "c.email_check", "c.email_checked_at", "c.phone", "c.linkedin_url",
      "c.origin", "c.lawful_basis", "c.lawful_basis_note", "c.lawful_basis_set_at", "c.notes", "c.created_at", "p.full_name as basis_by_name", "p.email as basis_by_email"])
    .select((eb) => [
      sql<string | null>`private.suppression_reason(c.organisation_id, c.id, c.company_id, 'email')`.as("email_suppressed"),
      sql<string | null>`private.suppression_reason(c.organisation_id, c.id, c.company_id, 'phone')`.as("phone_suppressed"),
      eb.selectFrom("contact_sources as s").select(sql<string[]>`array_agg(distinct s.provider order by s.provider)`.as("p")).whereRef("s.contact_id", "=", "c.id").as("providers"),
      eb.selectFrom("background_jobs as j").select("j.status").whereRef("j.contact_id", "=", "c.id").where("j.status", "in", ["queued", "running", "retrying"]).limit(1).as("checking"),
      // The same address at another company: someone may already be talking to this person.
      eb.selectFrom("contacts as o").innerJoin("companies as oc", "oc.id", "o.company_id").leftJoin("profiles as op", "op.id", "oc.owner_id")
        .select(sql<string>`oc.name || coalesce(' (' || coalesce(op.full_name, op.email) || ')', '')`.as("n"))
        .whereRef("o.organisation_id", "=", "c.organisation_id").whereRef("o.company_id", "<>", "c.company_id").where(sql<boolean>`lower(o.email) = lower(c.email)`).where("oc.merged_into_id", "is", null).limit(1).as("elsewhere"),
    ])
    .where("c.organisation_id", "=", organisationId).where("c.company_id", "=", companyId).orderBy("c.created_at").limit(200).execute();
}

const touch = async (tx: Tx, actor: Actor, companyId: string, summary: string, action: string, contactId: string) => {
  await rescoreCompany(tx, actor.organisationId, companyId);
  await recordActivity(tx, { organisationId: actor.organisationId, companyId, actorId: actor.userId, type: "contact", summary });
  // No names or addresses in the log, so erasing a person leaves nothing behind.
  await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action, entityType: "contact", entityId: contactId, details: { companyId } });
};
const label = (c: { full_name: string | null; job_title: string | null }) => c.full_name ?? c.job_title ?? "a contact";

/** A person's first entry moves the company on to having a contact. */
async function noteContactFound(tx: Tx, actor: Actor, company: { id: string; stage: Parameters<typeof advance>[0] }) {
  const next = advance(company.stage, "contact_identified");
  if (next) await moveStage(tx, actor, company, next, null, "a contact was added");
}

export async function addContact(actor: Actor, companyId: string, input: ContactInput): Promise<string> {
  return withUser(actor, async (tx) => {
    const company = await requireWorkable(tx, actor, companyId);
    const email = input.email ? normaliseEmail(input.email) : null;
    const basisSet = input.lawfulBasis !== "not_assessed";
    let id: string;
    try {
      ({ id } = await tx.insertInto("contacts").values({
        organisation_id: actor.organisationId, company_id: companyId, full_name: input.fullName, job_title: input.jobTitle, role_state: input.roleConfirmed ? "confirmed" : "unknown",
        email, email_origin: email ? "manual" : null, email_status: "unknown", phone: input.phone ? normalisePhone(input.phone) : null, linkedin_url: normaliseLinkedin(input.linkedinUrl),
        origin: "manual", lawful_basis: input.lawfulBasis, lawful_basis_note: basisSet ? input.lawfulBasisNote : null, lawful_basis_set_by: basisSet ? actor.userId : null,
        lawful_basis_set_at: basisSet ? new Date() : null, notes: input.notes, created_by: actor.userId,
      }).returning("id").executeTakeFirstOrThrow());
    } catch (error) {
      if (isUniqueViolation(error)) throw new AppError("conflict", "This company already has a contact with this email address.");
      throw error;
    }
    await tx.insertInto("contact_sources").values({ organisation_id: actor.organisationId, contact_id: id, provider: "manual", licence_note: `Entered by ${actor.name ?? actor.email}`, retrieved_at: new Date() }).execute();
    await noteContactFound(tx, actor, company);
    await touch(tx, actor, companyId, `Added contact ${label({ full_name: input.fullName, job_title: input.jobTitle })}`, "contact.add", id);
    return id;
  });
}

export async function updateContact(actor: Actor, companyId: string, contactId: string, input: ContactInput) {
  await withUser(actor, async (tx) => {
    await requireWorkable(tx, actor, companyId);
    const before = await tx.selectFrom("contacts").selectAll().where("organisation_id", "=", actor.organisationId).where("company_id", "=", companyId).where("id", "=", contactId).executeTakeFirst();
    if (!before) throw notFound("The contact");
    const email = input.email ? normaliseEmail(input.email) : null;
    const emailChanged = (before.email?.toLowerCase() ?? null) !== email;
    const basisChanged = before.lawful_basis !== input.lawfulBasis || (before.lawful_basis_note ?? null) !== input.lawfulBasisNote;
    const basisSet = input.lawfulBasis !== "not_assessed";
    try {
      await tx.updateTable("contacts").set({
        full_name: input.fullName, job_title: input.jobTitle, role_state: input.roleConfirmed ? "confirmed" : before.role_state === "confirmed" ? "unknown" : before.role_state,
        phone: input.phone ? normalisePhone(input.phone) : null, linkedin_url: normaliseLinkedin(input.linkedinUrl), notes: input.notes,
        // A new address starts unchecked. What was known of the old one does not carry over.
        ...(emailChanged ? { email, email_origin: email ? "manual" : null, email_status: "unknown", email_check: null, email_checked_at: null, email_verified_at: null } : {}),
        ...(basisChanged ? { lawful_basis: input.lawfulBasis, lawful_basis_note: basisSet ? input.lawfulBasisNote : null, lawful_basis_set_by: basisSet ? actor.userId : null, lawful_basis_set_at: basisSet ? new Date() : null } : {}),
      }).where("organisation_id", "=", actor.organisationId).where("id", "=", contactId).execute();
    } catch (error) {
      if (isUniqueViolation(error)) throw new AppError("conflict", "This company already has a contact with this email address.");
      throw error;
    }
    await touch(tx, actor, companyId, `Updated contact ${label(input.fullName ? { full_name: input.fullName, job_title: null } : before)}${basisChanged ? ", including the lawful basis" : ""}`, "contact.update", contactId);
  });
}

export async function deleteContact(actor: Actor, companyId: string, contactId: string, alsoSuppress: boolean) {
  await withUser(actor, async (tx) => {
    await requireWorkable(tx, actor, companyId);
    const row = await tx.deleteFrom("contacts").where("organisation_id", "=", actor.organisationId).where("company_id", "=", companyId).where("id", "=", contactId)
      .returning(["email", "phone"]).executeTakeFirst();
    if (!row) throw notFound("The contact");
    if (alsoSuppress) await suppressContact(tx, actor, row, "Removed from contacts and asked not to be contacted");
    await touch(tx, actor, companyId, alsoSuppress ? "Removed a contact and stopped further contact" : "Removed a contact", "contact.delete", contactId);
  });
}

export const contactProblems = () => {
  const problems = [apollo.configurationProblem(), hunter.configurationProblem()];
  return problems.every(Boolean) ? problems.filter((p): p is string => p !== null) : [];
};

/** Why email checks cannot run, or null. */
export const emailCheckProblem = () => hunter.configurationProblem();

/** Searches Apollo and Hunter, whichever are configured, in the background. */
export async function startContactSearch(actor: Actor, companyId: string) {
  authorise(actor, "contacts.search");
  const providers = [...(apollo.configurationProblem() ? [] : ["apollo"]), ...(hunter.configurationProblem() ? [] : ["hunter"])];
  if (!providers.length) throw new AppError("unavailable", `Contact search is not configured. ${contactProblems().join(" ")}`);
  const job = await withUser(actor, async (tx) => {
    const company = await requireWorkable(tx, actor, companyId);
    if (!company.canonical_domain) throw new AppError("invalid", "Add the company's own website first. Contacts are found by its domain.");
    const { contact_max_reveals } = await tx.selectFrom("organisations").select("contact_max_reveals").where("id", "=", actor.organisationId).executeTakeFirstOrThrow();
    try {
      const run = await tx.insertInto("contact_searches").values({ organisation_id: actor.organisationId, company_id: companyId, providers, max_reveals: contact_max_reveals, requested_by: actor.userId })
        .returning("id").executeTakeFirstOrThrow();
      await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "contacts.search", entityType: "company", entityId: companyId, details: { searchId: run.id, providers } });
      return insertJob(tx, { organisationId: actor.organisationId, type: "contacts.search", runId: run.id, idempotencyKey: run.id, createdBy: actor.userId, progressTotal: providers.length + contact_max_reveals });
    } catch (error) {
      if (isUniqueViolation(error, "contact_searches_one_active_key")) throw new AppError("conflict", "Contacts are already being searched for at this company.");
      throw error;
    }
  });
  await markDispatched(actor, job);
}

/** A check older than this is offered again. */
export const CHECK_FRESH_DAYS = 30;

/** Asks Hunter whether the mailbox exists. */
export async function checkContactEmail(actor: Actor, companyId: string, contactId: string) {
  const problem = hunter.configurationProblem();
  if (problem) throw new AppError("unavailable", `Email checks are not configured. ${problem}`);
  const job = await withUser(actor, async (tx) => {
    await requireWorkable(tx, actor, companyId);
    const contact = await tx.selectFrom("contacts").select(["email"]).select(sql<boolean>`coalesce(email_checked_at > now() - make_interval(days => ${CHECK_FRESH_DAYS}), false)`.as("fresh"))
      .where("organisation_id", "=", actor.organisationId).where("company_id", "=", companyId).where("id", "=", contactId).executeTakeFirst();
    if (!contact) throw notFound("The contact");
    if (!contact.email) throw new AppError("invalid", "This contact has no email address to check.");
    if (contact.fresh) throw new AppError("conflict", `This address was checked within the last ${CHECK_FRESH_DAYS} days.`);
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "contact.check_email", entityType: "contact", entityId: contactId, details: { companyId } });
    return insertJob(tx, { organisationId: actor.organisationId, type: "contacts.verify", runId: contactId, idempotencyKey: contactId, createdBy: actor.userId, progressTotal: 1 });
  });
  await markDispatched(actor, job);
}

/** What a provider found about one person. */
export interface FoundContact {
  fullName: string | null;
  jobTitle: string | null;
  email: { value: string; origin: Extract<EmailOrigin, "provider" | "guessed">; status: EmailStatus; check: EmailCheck | null; checkedAt: Date | null } | null;
  phone: string | null;
  linkedinUrl: string | null;
  source: { provider: "apollo" | "hunter"; ref: string | null; url: string | null; details: Record<string, unknown> };
}

/**
 * Stores a person a provider found, or adds the source to someone already
 * there. Never overwrites what a person entered: it only fills gaps.
 */
export async function storeFoundContact(tx: Tx, organisationId: string, companyId: string, found: FoundContact, origin: ContactOrigin = "licensed_provider"): Promise<"added" | "known"> {
  const keys = contactKeys({ email: found.email?.value ?? null, fullName: found.fullName });
  const phone = found.phone ? normalisePhone(found.phone) : null;
  const linkedin = normaliseLinkedin(found.linkedinUrl);
  const existing = (keys.email ? await tx.selectFrom("contacts").selectAll().where("organisation_id", "=", organisationId).where("company_id", "=", companyId).where(sql<boolean>`lower(email) = ${keys.email}`).executeTakeFirst() : undefined)
    ?? (found.source.ref ? await tx.selectFrom("contacts as c").innerJoin("contact_sources as s", "s.contact_id", "c.id").selectAll("c").where("c.organisation_id", "=", organisationId)
      .where("c.company_id", "=", companyId).where("s.provider", "=", found.source.provider).where("s.provider_ref", "=", found.source.ref).executeTakeFirst() : undefined)
    ?? (keys.name ? await tx.selectFrom("contacts").selectAll().where("organisation_id", "=", organisationId).where("company_id", "=", companyId)
      .where(sql<boolean>`lower(regexp_replace(normalize(full_name, NFKC), '\\s+', ' ', 'g')) = ${keys.name}`).executeTakeFirst() : undefined);

  let contactId: string;
  let outcome: "added" | "known";
  if (existing) {
    contactId = existing.id;
    outcome = "known";
    const addEmail = !existing.email && found.email;
    await tx.updateTable("contacts").set({
      full_name: existing.full_name ?? found.fullName, job_title: existing.job_title ?? found.jobTitle, phone: existing.phone ?? phone, linkedin_url: existing.linkedin_url ?? linkedin,
      ...(addEmail ? { email: found.email!.value, email_origin: found.email!.origin, email_status: found.email!.status, email_check: found.email!.check, email_checked_at: found.email!.checkedAt,
        email_verified_at: found.email!.status === "verified" ? found.email!.checkedAt : null } : {}),
    }).where("organisation_id", "=", organisationId).where("id", "=", existing.id).execute();
  } else {
    outcome = "added";
    ({ id: contactId } = await tx.insertInto("contacts").values({
      organisation_id: organisationId, company_id: companyId, full_name: found.fullName, job_title: found.jobTitle, phone, linkedin_url: linkedin, origin,
      email: found.email?.value ?? null, email_origin: found.email?.origin ?? null, email_status: found.email?.status ?? "unknown", email_check: found.email?.check ?? null,
      email_checked_at: found.email?.checkedAt ?? null, email_verified_at: found.email?.status === "verified" ? found.email.checkedAt : null,
    }).returning("id").executeTakeFirstOrThrow());
  }
  await tx.insertInto("contact_sources").values({
    organisation_id: organisationId, contact_id: contactId, provider: found.source.provider, provider_ref: found.source.ref, source_url: found.source.url,
    details: JSON.stringify(found.source.details), retrieved_at: new Date(),
    licence_note: found.source.provider === "apollo" ? "Apollo. Check the contract before exporting or keeping after cancellation." : "Hunter. Check the terms before exporting.",
  }).execute();
  return outcome;
}

/** The latest contact search at a company, with its progress. */
export async function latestContactSearch(tx: Tx, organisationId: string, companyId: string) {
  return tx.selectFrom("contact_searches as r").leftJoin("profiles as p", "p.id", "r.requested_by")
    .leftJoinLateral((eb) => eb.selectFrom("background_jobs as b").select(["b.status as job_status", "b.progress_done", "b.progress_total"]).whereRef("b.contact_search_id", "=", "r.id")
      .orderBy("b.created_at", "desc").limit(1).as("j"), (join) => join.onTrue())
    .select(["r.id", "r.status", "r.providers", "r.found", "r.added", "r.error_message", "r.created_at", "r.finished_at", "p.full_name as requester_name", "p.email as requester_email", "j.job_status", "j.progress_done", "j.progress_total"])
    .select((eb) => eb.selectFrom("provider_usage as u").select(sql<number>`coalesce(sum(u.counted_credits * u.unit_cost_usd), 0)`.as("c")).whereRef("u.contact_search_id", "=", "r.id").as("cost"))
    .where("r.organisation_id", "=", organisationId).where("r.company_id", "=", companyId).orderBy("r.created_at", "desc").limit(1).executeTakeFirst();
}

export const revealLimitInput = z.coerce.number().int().min(0).max(10);

export async function saveContactSettings(actor: Actor, maxReveals: number) {
  authorise(actor, "organisation.manage");
  await withUser(actor, async (tx) => {
    await tx.updateTable("organisations").set({ contact_max_reveals: maxReveals }).where("id", "=", actor.organisationId).execute();
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "contacts.settings", entityType: "organisation", entityId: actor.organisationId, details: { maxReveals } });
  });
}

// Personal data -----------------------------------------------------------

export const personQuery = z.string().trim().min(3, "Enter at least three characters").max(254);

/** Everything stored about people matching an email, phone number or name, for an access or deletion request. */
export async function findPersonalData(actor: Actor, query: string) {
  authorise(actor, "personal_data.manage");
  return withUser(actor, async (tx) => {
    const email = normaliseEmail(query);
    const phone = normalisePhone(query);
    const name = `%${query.toLowerCase().replace(/[\\%_]/g, "\\$&")}%`;
    const contacts = await tx.selectFrom("contacts as c").innerJoin("companies as co", "co.id", "c.company_id")
      .select(["c.id", "c.company_id", "c.full_name", "c.job_title", "c.email", "c.email_status", "c.phone", "c.linkedin_url", "c.origin", "c.lawful_basis", "c.lawful_basis_note", "c.notes", "c.created_at", "co.name as company_name"])
      .select((eb) => [
        eb.selectFrom("contact_sources as s").select(sql<string[]>`array_agg(s.provider || ', ' || to_char(s.retrieved_at at time zone 'Asia/Dubai', 'DD Mon YYYY') order by s.retrieved_at)`.as("s")).whereRef("s.contact_id", "=", "c.id").as("sources"),
        eb.selectFrom("outreach_history as h").select((e) => e.fn.countAll<number>().as("n")).whereRef("h.contact_id", "=", "c.id").as("outreach"),
        eb.selectFrom("outreach_drafts as d").select((e) => e.fn.countAll<number>().as("n")).whereRef("d.contact_id", "=", "c.id").as("drafts"),
      ])
      .where("c.organisation_id", "=", actor.organisationId)
      .where((eb) => eb.or([
        ...(email ? [eb(sql`lower(c.email)`, "=", email)] : []), ...(phone ? [eb("c.phone", "=", phone)] : []), eb(sql`lower(c.full_name)`, "like", name),
      ]))
      .orderBy("c.created_at").limit(100).execute();
    // Names a website published, kept as evidence about a company.
    const evidence = await tx.selectFrom("company_evidence as e").innerJoin("companies as co", "co.id", "e.company_id").select(["e.id", "e.company_id", "e.field", "e.value", "e.source_url", "co.name as company_name"])
      .where("e.organisation_id", "=", actor.organisationId).where("e.field", "in", ["person", "email", "phone"]).where("e.superseded_at", "is", null)
      .where((eb) => eb.or([eb(sql`lower(e.value)`, "like", name), ...(email ? [eb(sql`lower(e.value)`, "=", email)] : [])])).limit(100).execute();
    const suppressed = await tx.selectFrom("suppression_list").select(["id", "kind", "value", "channel", "reason", "created_at"]).where("organisation_id", "=", actor.organisationId)
      .where("value", "in", [email, phone, query.toLowerCase()].filter((v): v is string => Boolean(v))).execute();
    return { contacts, evidence, suppressed };
  });
}

/**
 * Deletes people, the messages written to them and the notes about them, and
 * optionally keeps them from being contacted again. Outreach records stay,
 * without the person, so counts remain true.
 */
export async function erasePeople(actor: Actor, contactIds: string[], keepSuppressed: boolean): Promise<number> {
  authorise(actor, "personal_data.manage");
  return withUser(actor, async (tx) => {
    const org = actor.organisationId;
    const rows = await tx.selectFrom("contacts").select(["id", "company_id", "email", "phone"]).where("organisation_id", "=", org).where("id", "in", contactIds).execute();
    if (!rows.length) throw notFound("These contacts");
    const ids = rows.map((r) => r.id);
    await tx.deleteFrom("outreach_drafts").where("organisation_id", "=", org).where("contact_id", "in", ids).execute();
    await tx.updateTable("outreach_history").set({ notes: null }).where("organisation_id", "=", org).where("contact_id", "in", ids).execute();
    await tx.deleteFrom("contacts").where("organisation_id", "=", org).where("id", "in", ids).execute();
    if (keepSuppressed) for (const row of rows) await suppressContact(tx, actor, row, "Asked for their data to be deleted");
    for (const companyId of new Set(rows.map((r) => r.company_id))) {
      await rescoreCompany(tx, org, companyId);
      await recordActivity(tx, { organisationId: org, companyId, actorId: actor.userId, type: "contact", summary: "Removed a contact's personal data on request" });
    }
    await audit(tx, { organisationId: org, actorId: actor.userId, action: "personal_data.erase", entityType: "contact", details: { count: rows.length, suppressed: keepSuppressed } });
    return rows.length;
  });
}
