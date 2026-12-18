import { sql } from "kysely";
import { z } from "zod";
import { normaliseName, normaliseUrl } from "@/domain/companies/normalise";
import { parseEmirate } from "@/domain/geography";
import { claimKey, PROJECT_STAGES, type VerifiedClaim } from "@/domain/research/evidence";
import type { Actor } from "@/server/auth/permissions";
import { withUser, type Tx } from "@/server/db/client";
import { notFound } from "@/server/errors";
import { audit, recordActivity } from "@/server/repositories/audit";
import { requireEditable } from "./companies";
import { rescoreCompany } from "./scoring";

interface ReadPage { url: string; retrievedAt: Date; origin: "website" | "public_web" }

/**
 * Stores what a reading of the website and of public sources found. Claims from the same pages are
 * replaced, claims from pages that were not read again stay, and a person's
 * judgement of an unchanged claim is kept.
 */
export async function storeFindings(
  tx: Tx,
  run: { id: string; organisationId: string; companyId: string },
  found: { claims: VerifiedClaim[]; read: ReadPage[]; gone: string[] },
): Promise<void> {
  const { organisationId, companyId } = run;
  const company = await tx.selectFrom("companies").selectAll().where("organisation_id", "=", organisationId).where("id", "=", companyId).forUpdate().executeTakeFirstOrThrow();

  const earlier = await tx.selectFrom("company_evidence")
    .select(["id", "field", "value", "factor", "strength", "project_stage", "source_url", "verification", "verified_by", "verified_at", "superseded_at"])
    .where("organisation_id", "=", organisationId).where("company_id", "=", companyId).where("origin", "in", ["website", "public_web"]).orderBy("created_at", "desc").execute();
  const judged = new Map<string, (typeof earlier)[number]>();
  for (const row of earlier) if (row.verification !== "unverified" && !judged.has(claimKey(row.field, row.value))) judged.set(claimKey(row.field, row.value), row);
  const keys = new Set(found.claims.map((c) => claimKey(c.field, c.value)));
  const reread = new Set([...found.read.map((p) => p.url), ...found.gone]);
  const replaced = earlier.filter((r) => !r.superseded_at && (keys.has(claimKey(r.field, r.value)) || (r.source_url !== null && reread.has(r.source_url)))).map((r) => r.id);
  if (replaced.length) await tx.updateTable("company_evidence").set({ superseded_at: new Date() }).where("organisation_id", "=", organisationId).where("id", "in", replaced).execute();

  const sources = new Map<string, { id: string; retrievedAt: Date }>();
  for (const page of found.read) {
    if (!found.claims.some((c) => c.url === page.url)) continue;
    const { id } = await tx.insertInto("company_sources").values({ organisation_id: organisationId, company_id: companyId, origin: page.origin, source_url: page.url, retrieved_at: page.retrievedAt })
      .onConflict((c) => c.columns(["company_id", "origin", "run_id", "source_url"]).doUpdateSet({ retrieved_at: page.retrievedAt })).returning("id").executeTakeFirstOrThrow();
    sources.set(page.url, { id, retrievedAt: page.retrievedAt });
  }

  if (found.claims.length) {
    await tx.insertInto("company_evidence").values(found.claims.map((c) => {
      const source = sources.get(c.url)!;
      const before = judged.get(claimKey(c.field, c.value));
      // "Verified" was said of one exact meaning. "Disputed" holds whatever the new reading makes of it.
      const keep = before && (before.verification === "disputed" || (before.factor === c.factor && before.strength === c.strength && before.project_stage === c.projectStage)) ? before : null;
      return {
        organisation_id: organisationId, company_id: companyId, source_id: source.id, research_run_id: run.id, field: c.field, value: c.value, supporting_text: c.quote, source_url: c.url,
        origin: c.origin, confidence: c.confidence, retrieved_at: source.retrievedAt, factor: c.factor, strength: c.strength, project_stage: c.projectStage, stated_on: c.statedOn,
        ...(keep ? { verification: keep.verification, verified_by: keep.verified_by, verified_at: keep.verified_at } : {}),
      };
    })).execute();
  }

  // Fills gaps only, and never from a claim that is weak or that someone has disputed.
  const order = { high: 0, medium: 1, low: 2 } as const;
  // Only the company's own website speaks for its name, segment and contact details.
  const best = (field: string) => found.claims.filter((c) => c.field === field && c.origin === "website" && c.confidence !== "low" && judged.get(claimKey(c.field, c.value))?.verification !== "disputed")
    .sort((a, b) => order[a.confidence] - order[b.confidence])[0]?.value ?? null;
  const name = company.name_established ? null : best("name");
  const segment = company.segment_id ? null : best("segment");
  const segmentId = segment ? (await tx.selectFrom("customer_segments").select("id").where("organisation_id", "=", organisationId).where("name", "=", segment).executeTakeFirst())?.id : null;
  await tx.updateTable("companies").set({
    researched_at: new Date(), phone: company.phone ?? best("phone"), email: company.email ?? best("email"), description: company.description ?? best("description"),
    ...(segmentId ? { segment_id: segmentId } : {}), ...(name ? { name, name_normalised: normaliseName(name), name_established: true } : {}),
  }).where("organisation_id", "=", organisationId).where("id", "=", companyId).execute();
  const emirates = found.claims.flatMap((c) => (c.field === "emirate" && c.origin === "website" && c.confidence !== "low" ? (parseEmirate(c.value) ?? []) : []));
  if (emirates.length) {
    await tx.insertInto("company_locations").values(emirates.map((emirate) => ({ organisation_id: organisationId, company_id: companyId, emirate }))).onConflict((c) => c.doNothing()).execute();
  }
  await rescoreCompany(tx, organisationId, companyId);
}

export const verdictInput = z.enum(["verified", "unverified", "disputed"]);

/** Records whether a person agrees with a claim. A disputed claim stops counting at once. */
export async function judgeEvidence(actor: Actor, companyId: string, evidenceId: string, verdict: z.infer<typeof verdictInput>) {
  await withUser(actor, async (tx) => {
    await requireEditable(tx, actor, companyId);
    const judged = verdict !== "unverified";
    const row = await tx.updateTable("company_evidence").set({ verification: verdict, verified_by: judged ? actor.userId : null, verified_at: judged ? new Date() : null })
      .where("organisation_id", "=", actor.organisationId).where("company_id", "=", companyId).where("id", "=", evidenceId).where("superseded_at", "is", null)
      .returning(["field", "value"]).executeTakeFirst();
    if (!row) throw notFound("This evidence");
    await rescoreCompany(tx, actor.organisationId, companyId);
    const did = { verified: "Verified", disputed: "Disputed", unverified: "Removed the check on" }[verdict];
    await recordActivity(tx, { organisationId: actor.organisationId, companyId, actorId: actor.userId, type: "evidence", summary: `${did} evidence: ${row.value.slice(0, 120)}` });
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "evidence.judge", entityType: "company_evidence", entityId: evidenceId, details: { companyId, field: row.field, verdict } });
  });
}

/** What a salesperson can record, and the part of the score it speaks to. */
export const EVIDENCE_KINDS = {
  interest: { label: "Interest confirmed by the company", field: "interest", factor: "confirmed_interest" },
  project: { label: "Active project", field: "project", factor: "active_project" },
  procurement: { label: "Tender or technical requirement", field: "project", factor: "procurement" },
  service_fit: { label: "Need for our services", field: "automation_need", factor: "service_compatibility" },
  partnership: { label: "Partnership potential", field: "partnership", factor: "partnership_potential" },
  portfolio: { label: "Relevant past project", field: "project", factor: "project_portfolio" },
  person: { label: "Decision-maker, as name and role", field: "person", factor: null },
  note: { label: "Other fact", field: "note", factor: null },
} as const;

const optionalText = (max: number) => z.string().trim().max(max).transform((v) => v || null);
export const evidenceInput = z.object({
  kind: z.enum(Object.keys(EVIDENCE_KINDS) as [keyof typeof EVIDENCE_KINDS]),
  value: z.string().trim().min(3, "Describe what you know").max(500),
  strength: z.enum(["strong", "partial", "against"]),
  projectStage: z.enum(PROJECT_STAGES),
  sourceUrl: optionalText(2048).refine((v) => !v || normaliseUrl(v), "Enter a full web address"),
  sourceNote: optionalText(300),
  statedOn: z.union([z.literal("").transform(() => null), z.iso.date("Enter a date")]),
}).refine((v) => v.sourceUrl || v.sourceNote, { path: ["sourceNote"], message: "Say how you know, or add a web address" });

export async function addEvidence(actor: Actor, companyId: string, input: z.infer<typeof evidenceInput>) {
  await withUser(actor, async (tx) => {
    await requireEditable(tx, actor, companyId);
    const kind = EVIDENCE_KINDS[input.kind];
    const url = input.sourceUrl ? normaliseUrl(input.sourceUrl)!.url : null;
    const source = await tx.insertInto("company_sources").values({ organisation_id: actor.organisationId, company_id: companyId, origin: "manual", source_url: url, source_note: `Entered by ${actor.name ?? actor.email}` })
      .onConflict((c) => c.doNothing()).returning("id").executeTakeFirst()
      ?? await tx.selectFrom("company_sources").select("id").where("organisation_id", "=", actor.organisationId).where("company_id", "=", companyId).where("origin", "=", "manual")
        .where("run_id", "is", null).where(sql<boolean>`source_url is not distinct from ${url}`).executeTakeFirstOrThrow();
    const { id } = await tx.insertInto("company_evidence").values({
      organisation_id: actor.organisationId, company_id: companyId, source_id: source.id, field: kind.field, value: input.value, supporting_text: input.sourceNote, source_url: url, origin: "manual",
      confidence: "high", verification: "verified", verified_by: actor.userId, verified_at: new Date(), factor: kind.factor, strength: kind.factor ? input.strength : null,
      project_stage: kind.field === "project" ? input.projectStage : null, stated_on: input.statedOn,
    }).returning("id").executeTakeFirstOrThrow();
    await rescoreCompany(tx, actor.organisationId, companyId);
    await recordActivity(tx, { organisationId: actor.organisationId, companyId, actorId: actor.userId, type: "evidence", summary: `Added evidence: ${kind.label.toLowerCase()}` });
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "evidence.add", entityType: "company_evidence", entityId: id, details: { companyId, kind: input.kind } });
  });
}
