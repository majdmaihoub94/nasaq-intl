import { sql } from "kysely";
import { z } from "zod";
import { normaliseEmail, normalisePhone, normaliseUrl } from "@/domain/companies/normalise";
import { CHANNELS, type Channel } from "@/domain/outreach";
import { authorise, type Actor } from "@/server/auth/permissions";
import { withUser, type Tx } from "@/server/db/client";
import { AppError, notFound } from "@/server/errors";
import { audit } from "@/server/repositories/audit";
import { rescoreCompany } from "./scoring";

export type SuppressionKind = "email" | "phone" | "domain";

/** One spelling of each address, so that a check cannot miss a variant. */
export function normaliseSuppression(kind: SuppressionKind, value: string): string | null {
  if (kind === "email") return normaliseEmail(value);
  if (kind === "phone") return normalisePhone(value);
  const bare = value.trim().replace(/^@/, "");
  return normaliseUrl(bare)?.domain ?? null;
}

export const suppressionInput = z.object({
  kind: z.enum(["email", "phone", "domain"]),
  value: z.string().trim().min(3, "Enter an address, number or domain").max(254),
  channel: z.enum(CHANNELS).nullable(),
  reason: z.string().trim().min(3, "Say why, for example who asked").max(300),
}).transform((v, ctx) => {
  const value = normaliseSuppression(v.kind, v.value);
  if (!value) {
    ctx.addIssue({ code: "custom", path: ["value"], message: { email: "Enter a valid email address", phone: "Enter a valid phone number", domain: "Enter a company's own domain, such as example.ae" }[v.kind] });
    return z.NEVER;
  }
  return { ...v, value };
});

/** Companies whose readiness a suppression may change. */
async function affected(tx: Tx, organisationId: string, kind: SuppressionKind, value: string): Promise<string[]> {
  const rows = kind === "domain"
    ? await tx.selectFrom("companies").select("id").where("organisation_id", "=", organisationId).where("canonical_domain", "=", value).where("merged_into_id", "is", null).execute()
    : await tx.selectFrom("contacts").select("company_id as id").distinct().where("organisation_id", "=", organisationId)
      .where(kind === "email" ? sql<boolean>`lower(email) = ${value}` : sql<boolean>`phone = ${value}`).execute();
  return rows.map((r) => r.id);
}

/** Inserts and rescores. Anyone in the organisation may stop contact with someone. */
export async function suppress(tx: Tx, actor: Actor, entry: { kind: SuppressionKind; value: string; channel: Channel | null; reason: string }): Promise<boolean> {
  const added = await tx.insertInto("suppression_list").values({ organisation_id: actor.organisationId, kind: entry.kind, value: entry.value, channel: entry.channel, reason: entry.reason, created_by: actor.userId })
    .onConflict((c) => c.doNothing()).returning("id").executeTakeFirst();
  if (!added) return false;
  for (const companyId of await affected(tx, actor.organisationId, entry.kind, entry.value)) await rescoreCompany(tx, actor.organisationId, companyId);
  // The value is the identifier itself, so the log keeps only its kind.
  await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "suppression.add", entityType: "suppression", entityId: added.id, details: { kind: entry.kind, channel: entry.channel } });
  return true;
}

/** Stops all contact with one person: their email and phone, on every channel. */
export async function suppressContact(tx: Tx, actor: Actor, contact: { email: string | null; phone: string | null }, reason: string) {
  if (contact.email) await suppress(tx, actor, { kind: "email", value: contact.email.toLowerCase(), channel: null, reason });
  if (contact.phone) await suppress(tx, actor, { kind: "phone", value: contact.phone, channel: null, reason });
}

export async function addSuppression(actor: Actor, input: z.infer<typeof suppressionInput>) {
  await withUser(actor, async (tx) => {
    if (!(await suppress(tx, actor, input))) throw new AppError("conflict", "This is already on the list.");
  });
}

export async function removeSuppression(actor: Actor, id: string) {
  authorise(actor, "suppression.remove");
  await withUser(actor, async (tx) => {
    const row = await tx.deleteFrom("suppression_list").where("organisation_id", "=", actor.organisationId).where("id", "=", id).returning(["kind", "value", "channel"]).executeTakeFirst();
    if (!row) throw notFound("This entry");
    for (const companyId of await affected(tx, actor.organisationId, row.kind as SuppressionKind, row.value)) await rescoreCompany(tx, actor.organisationId, companyId);
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "suppression.remove", entityType: "suppression", entityId: id, details: { kind: row.kind, channel: row.channel } });
  });
}

export const SUPPRESSION_PAGE = 50;
export const suppressionFilters = z.object({ q: z.string().trim().max(254).catch(""), page: z.coerce.number().int().min(1).max(10_000).catch(1) });

export async function listSuppression(actor: Actor, filters: z.infer<typeof suppressionFilters>) {
  return withUser(actor, async (tx) => {
    const like = `%${filters.q.toLowerCase().replace(/[\\%_]/g, "\\$&")}%`;
    const base = tx.selectFrom("suppression_list as s").where("s.organisation_id", "=", actor.organisationId).$if(filters.q !== "", (q) => q.where("s.value", "like", like));
    const { total } = await base.select((eb) => eb.fn.countAll<number>().as("total")).executeTakeFirstOrThrow();
    const rows = await base.leftJoin("profiles as p", "p.id", "s.created_by").select(["s.id", "s.kind", "s.value", "s.channel", "s.reason", "s.created_at", "p.full_name as creator_name", "p.email as creator_email"])
      .orderBy("s.created_at", "desc").orderBy("s.id").limit(SUPPRESSION_PAGE).offset((filters.page - 1) * SUPPRESSION_PAGE).execute();
    return { rows, total };
  });
}

/** Why this person may not be approached on this channel, or null. Read before the database refuses it. */
export async function suppressionReason(tx: Tx, organisationId: string, companyId: string, contactId: string | null, channel: Channel): Promise<string | null> {
  const { rows } = await sql<{ reason: string | null }>`select private.suppression_reason(${organisationId}::uuid, ${contactId}::uuid, ${companyId}::uuid, ${channel}::public.outreach_channel) as reason`.execute(tx);
  return rows[0]?.reason ?? null;
}

/** Turns the database's refusal into a message. */
export function isSuppressedError(error: unknown): error is { detail?: string } {
  const e = error as { code?: string; message?: string } | null;
  return e?.code === "23514" && e.message === "SUPPRESSED";
}
