import { sql } from "kysely";
import { z } from "zod";
import { CHANNEL_LABELS } from "@/domain/labels";
import { CALLING_RULE, callingAllowed, CHANNELS, obstacles, OUTCOME_STAGE, OUTCOMES, OUTCOMES_BY_CHANNEL, type Channel, type Recipient } from "@/domain/outreach";
import { advance } from "@/domain/pipeline";
import type { Actor } from "@/server/auth/permissions";
import { withUser, type Tx } from "@/server/db/client";
import { AppError, notFound } from "@/server/errors";
import { claude } from "@/server/providers/ai/claude";
import { audit, recordActivity } from "@/server/repositories/audit";
import { insertJob } from "@/server/repositories/jobs";
import { moveStage, requireWorkable } from "./companies";
import { latestContactSearch, listCompanyContacts } from "./contacts";
import { markDispatched } from "./runs";
import { rescoreCompany } from "./scoring";
import { isSuppressedError, suppress, suppressContact, suppressionReason } from "./suppression";

const blank = (max: number) => z.string().trim().max(max).transform((v) => v || null);

async function recipient(tx: Tx, organisationId: string, companyId: string, contactId: string | null): Promise<(Recipient & { id: string; full_name: string | null; job_title: string | null }) | null> {
  if (!contactId) return null;
  const c = await tx.selectFrom("contacts").select(["id", "full_name", "job_title", "email", "email_status", "phone", "linkedin_url", "lawful_basis"])
    .where("organisation_id", "=", organisationId).where("company_id", "=", companyId).where("id", "=", contactId).executeTakeFirst();
  if (!c) throw notFound("The contact");
  return { ...c, emailStatus: c.email_status, linkedinUrl: c.linkedin_url, lawfulBasis: c.lawful_basis };
}

/** Refuses, with every reason a person can act on, a message that may not go to this person. */
async function requireReachable(tx: Tx, organisationId: string, companyId: string, contactId: string | null, channel: Channel) {
  const contact = await recipient(tx, organisationId, companyId, contactId);
  const reasons = obstacles(channel, contact);
  const suppressed = await suppressionReason(tx, organisationId, companyId, contactId, channel);
  if (suppressed) throw new AppError("forbidden", `This ${contactId ? "person" : "company"} must not be contacted${channel === "in_person" ? "" : ` by ${CHANNEL_LABELS[channel].toLowerCase()}`}: ${suppressed}.`);
  if (reasons.length) throw new AppError("invalid", reasons.join(" "));
  return contact;
}

const suppressedMessage = (error: { detail?: string }) => new AppError("forbidden", `This person must not be contacted${error.detail ? `: ${error.detail}` : ""}.`);

/** Why Claude cannot draft, or null. */
export const draftingProblem = () => claude.configurationProblem();

export const draftInput = z.object({
  contactId: z.uuid().nullable(),
  channel: z.enum(CHANNELS),
  language: z.enum(["en", "ar"]),
  purpose: z.string().trim().min(3, "Say what the message is for").max(300),
  subject: blank(200),
  body: z.string().trim().max(2500),
  write: z.boolean(),
}).superRefine((v, ctx) => {
  if (v.write) return;
  if (!v.body) ctx.addIssue({ code: "custom", path: ["body"], message: "Write the message, or ask Claude to draft it" });
  if (v.channel === "email" && !v.subject) ctx.addIssue({ code: "custom", path: ["subject"], message: "An email needs a subject" });
});

/** A draft written by the salesperson, or one Claude writes in the background. */
export async function createDraft(actor: Actor, companyId: string, input: z.infer<typeof draftInput>): Promise<string> {
  if (input.write) {
    const problem = claude.configurationProblem();
    if (problem) throw new AppError("unavailable", `Drafting with Claude is not configured. ${problem}`);
  }
  const created = await withUser(actor, async (tx) => {
    await requireWorkable(tx, actor, companyId);
    await requireReachable(tx, actor.organisationId, companyId, input.contactId, input.channel);
    let id: string;
    try {
      ({ id } = await tx.insertInto("outreach_drafts").values({
        organisation_id: actor.organisationId, company_id: companyId, contact_id: input.contactId, channel: input.channel, language: input.language, purpose: input.purpose,
        subject: input.write ? null : input.channel === "email" ? input.subject : null, body: input.write ? "" : input.body, writing: input.write, created_by: actor.userId,
      }).returning("id").executeTakeFirstOrThrow());
    } catch (error) {
      if (isSuppressedError(error)) throw suppressedMessage(error);
      throw error;
    }
    await recordActivity(tx, { organisationId: actor.organisationId, companyId, actorId: actor.userId, type: "outreach", summary: `${input.write ? "Asked Claude to draft" : "Drafted"} a ${CHANNEL_LABELS[input.channel].toLowerCase()}` });
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "outreach.draft", entityType: "outreach_draft", entityId: id, details: { companyId, channel: input.channel, ai: input.write } });
    const job = input.write ? await insertJob(tx, { organisationId: actor.organisationId, type: "outreach.write", runId: id, idempotencyKey: id, createdBy: actor.userId, progressTotal: 1 }) : null;
    return { id, job };
  });
  if (created.job) await markDispatched(actor, created.job);
  return created.id;
}

async function requireDraft(tx: Tx, actor: Actor, draftId: string) {
  const draft = await tx.selectFrom("outreach_drafts").selectAll().where("organisation_id", "=", actor.organisationId).where("id", "=", draftId).executeTakeFirst();
  if (!draft) throw notFound("The draft");
  const company = await requireWorkable(tx, actor, draft.company_id);
  return { ...draft, company };
}

export const draftEdit = z.object({ subject: blank(200), body: z.string().trim().min(1, "The message is empty").max(2500) });

/** Any change needs approving again. */
export async function editDraft(actor: Actor, draftId: string, input: z.infer<typeof draftEdit>) {
  await withUser(actor, async (tx) => {
    const draft = await requireDraft(tx, actor, draftId);
    if (draft.writing) throw new AppError("conflict", "Claude is still writing this draft.");
    if (draft.status === "rejected") throw new AppError("conflict", "This draft was discarded.");
    if (draft.channel === "email" && !input.subject) throw new AppError("invalid", "An email needs a subject.");
    try {
      await tx.updateTable("outreach_drafts").set({ subject: draft.channel === "email" ? input.subject : null, body: input.body, status: "draft", reviewed_by: null, reviewed_at: null, error_message: null })
        .where("organisation_id", "=", actor.organisationId).where("id", "=", draftId).execute();
    } catch (error) {
      if (isSuppressedError(error)) throw suppressedMessage(error);
      throw error;
    }
  });
}

/** The explicit approval that must come before anything is sent. Checked again at that moment. */
export async function approveDraft(actor: Actor, draftId: string) {
  await withUser(actor, async (tx) => {
    const draft = await requireDraft(tx, actor, draftId);
    if (draft.writing) throw new AppError("conflict", "Claude is still writing this draft.");
    if (draft.status !== "draft") throw new AppError("conflict", draft.status === "approved" ? "This draft is already approved." : "This draft was discarded.");
    if (!draft.body.trim()) throw new AppError("invalid", "This draft is empty. Write the message first.");
    await requireReachable(tx, actor.organisationId, draft.company_id, draft.contact_id, draft.channel);
    try {
      await tx.updateTable("outreach_drafts").set({ status: "approved", reviewed_by: actor.userId, reviewed_at: new Date() }).where("organisation_id", "=", actor.organisationId).where("id", "=", draftId).execute();
    } catch (error) {
      if (isSuppressedError(error)) throw suppressedMessage(error);
      throw error;
    }
    const next = advance(draft.company.stage, "ready_for_outreach");
    if (next) await moveStage(tx, actor, draft.company, next, null, "a message was approved");
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "outreach.approve", entityType: "outreach_draft", entityId: draftId, details: { companyId: draft.company_id } });
  });
}

export async function discardDraft(actor: Actor, draftId: string) {
  await withUser(actor, async (tx) => {
    const draft = await requireDraft(tx, actor, draftId);
    if (draft.status === "rejected") return;
    await tx.updateTable("outreach_drafts").set({ status: "rejected", writing: false, reviewed_by: actor.userId, reviewed_at: new Date() })
      .where("organisation_id", "=", actor.organisationId).where("id", "=", draftId).execute();
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "outreach.discard", entityType: "outreach_draft", entityId: draftId, details: { companyId: draft.company_id } });
  });
}

export const outreachInput = z.object({
  contactId: z.uuid().nullable(),
  channel: z.enum(CHANNELS),
  outcome: z.enum(Object.keys(OUTCOMES) as [keyof typeof OUTCOMES]),
  draftId: z.uuid().nullable(),
  notes: blank(1000),
}).refine((v) => OUTCOMES_BY_CHANNEL[v.channel].includes(v.outcome), { path: ["outcome"], message: "Choose an outcome for this channel" });

/**
 * Records contact that a person made: a message they sent from their own
 * account, or a call. The app itself sends nothing.
 */
export async function recordOutreach(actor: Actor, companyId: string, input: z.infer<typeof outreachInput>, now = new Date()) {
  await withUser(actor, async (tx) => {
    const company = await requireWorkable(tx, actor, companyId);
    const refusal = input.outcome === "asked_no_contact" || input.outcome === "bounced";
    if (input.channel === "phone" && !refusal && !callingAllowed(now)) throw new AppError("forbidden", `${CALLING_RULE} Record the call when it is made.`);
    if (input.draftId) {
      const draft = await tx.selectFrom("outreach_drafts").select(["status", "company_id", "contact_id", "channel"]).where("organisation_id", "=", actor.organisationId).where("id", "=", input.draftId).executeTakeFirst();
      if (!draft || draft.company_id !== companyId) throw notFound("The draft");
      if (draft.status !== "approved") throw new AppError("forbidden", "Approve the draft before recording it as sent.");
      if (draft.contact_id !== input.contactId || draft.channel !== input.channel) throw new AppError("invalid", "This draft was written for another person or channel.");
    }
    const contact = refusal ? await recipient(tx, actor.organisationId, companyId, input.contactId) : await requireReachable(tx, actor.organisationId, companyId, input.contactId, input.channel);
    try {
      await tx.insertInto("outreach_history").values({
        organisation_id: actor.organisationId, company_id: companyId, contact_id: input.contactId, draft_id: input.draftId, channel: input.channel, outcome: input.outcome, notes: input.notes,
        approved_by: input.draftId ? (await tx.selectFrom("outreach_drafts").select("reviewed_by").where("id", "=", input.draftId).executeTakeFirstOrThrow()).reviewed_by : null,
        performed_by: actor.userId, performed_at: now,
      }).execute();
    } catch (error) {
      if (isSuppressedError(error)) throw suppressedMessage(error);
      throw error;
    }
    if (input.outcome === "asked_no_contact") {
      if (contact) await suppressContact(tx, actor, contact, `Asked not to be contacted (${CHANNEL_LABELS[input.channel].toLowerCase()})`);
      // The company itself asked: stop every channel to its domain.
      else if (company.canonical_domain) await suppress(tx, actor, { kind: "domain", value: company.canonical_domain, channel: null, reason: "The company asked not to be contacted" });
    }
    if (input.outcome === "bounced" && input.contactId) {
      await tx.updateTable("contacts").set({ email_status: "invalid" }).where("organisation_id", "=", actor.organisationId).where("id", "=", input.contactId).execute();
    }
    const target = OUTCOME_STAGE[input.outcome];
    const next = target ? advance(company.stage, target) : null;
    if (next) await moveStage(tx, actor, company, next, null, OUTCOMES[input.outcome].toLowerCase());
    await rescoreCompany(tx, actor.organisationId, companyId);
    const who = contact ? ` with ${contact.full_name ?? contact.job_title ?? "a contact"}` : "";
    await recordActivity(tx, { organisationId: actor.organisationId, companyId, actorId: actor.userId, type: "outreach", summary: `${CHANNEL_LABELS[input.channel]}${who}: ${OUTCOMES[input.outcome].toLowerCase()}` });
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "outreach.record", entityType: "company", entityId: companyId, details: { channel: input.channel, outcome: input.outcome, draftId: input.draftId } });
  });
}

/** Everything the sales section of a company page shows. */
export async function getSalesView(actor: Actor, companyId: string) {
  return withUser(actor, async (tx) => {
    const org = actor.organisationId;
    const contacts = await listCompanyContacts(tx, org, companyId);
    const drafts = await tx.selectFrom("outreach_drafts as d").leftJoin("profiles as p", "p.id", "d.created_by").leftJoin("profiles as r", "r.id", "d.reviewed_by")
      .select(["d.id", "d.contact_id", "d.channel", "d.language", "d.purpose", "d.subject", "d.body", "d.status", "d.writing", "d.error_message", "d.evidence", "d.model", "d.created_at", "d.reviewed_at",
        "p.full_name as author_name", "p.email as author_email", "r.full_name as reviewer_name", "r.email as reviewer_email"])
      .select((eb) => eb.selectFrom("outreach_history as h").select("h.performed_at").whereRef("h.draft_id", "=", "d.id").orderBy("h.performed_at", "desc").limit(1).as("sent_at"))
      .where("d.organisation_id", "=", org).where("d.company_id", "=", companyId)
      .where((eb) => eb.or([eb("d.status", "<>", "rejected"), eb("d.created_at", ">", sql<Date>`now() - interval '7 days'`)]))
      .orderBy("d.created_at", "desc").limit(30).execute();
    const history = await tx.selectFrom("outreach_history as h").leftJoin("contacts as c", "c.id", "h.contact_id").leftJoin("profiles as p", "p.id", "h.performed_by")
      .select(["h.id", "h.channel", "h.outcome", "h.notes", "h.performed_at", "h.draft_id", "c.full_name", "c.job_title", "p.full_name as performer_name", "p.email as performer_email"])
      .where("h.organisation_id", "=", org).where("h.company_id", "=", companyId).orderBy("h.performed_at", "desc").limit(50).execute();
    const tasks = await tx.selectFrom("tasks as t").leftJoin("profiles as p", "p.id", "t.assigned_to").leftJoin("contacts as c", "c.id", "t.contact_id")
      .select(["t.id", "t.title", "t.due_at", "t.status", "t.notes", "t.assigned_to", "t.completed_at", "p.full_name as assignee_name", "p.email as assignee_email", "c.full_name as contact_name"])
      .where("t.organisation_id", "=", org).where("t.company_id", "=", companyId)
      .where((eb) => eb.or([eb("t.status", "=", "open"), eb("t.updated_at", ">", sql<Date>`now() - interval '14 days'`)]))
      .orderBy(sql`t.status = 'open' desc`).orderBy(sql`t.due_at asc nulls last`).limit(50).execute();
    const search = await latestContactSearch(tx, org, companyId);
    return { contacts, drafts, history, tasks, search };
  });
}

/** One person's drafts that wait for them: to approve, or approved and not yet sent. */
export async function listMyDrafts(actor: Actor, limit = 20) {
  return withUser(actor, (tx) => tx.selectFrom("outreach_drafts as d").innerJoin("companies as co", "co.id", "d.company_id").leftJoin("contacts as c", "c.id", "d.contact_id")
    .select(["d.id", "d.company_id", "d.channel", "d.status", "d.writing", "d.error_message", "d.created_at", "co.name as company_name", "co.name_established", "c.full_name", "c.job_title"])
    .where("d.organisation_id", "=", actor.organisationId).where("d.created_by", "=", actor.userId).where("d.status", "in", ["draft", "approved"])
    .where((eb) => eb.not(eb.exists(eb.selectFrom("outreach_history as h").select("h.id").whereRef("h.draft_id", "=", "d.id"))))
    .orderBy("d.created_at", "desc").limit(limit).execute());
}
