import { sql } from "kysely";
import { compareCompanies, type ExistingCompany, type IncomingCompany } from "@/domain/companies/dedupe";
import { normaliseName } from "@/domain/companies/normalise";
import { EMIRATE_NAMES, type Emirate } from "@/domain/geography";
import { ORIGIN_LABELS } from "@/domain/labels";
import type { Tx } from "@/server/db/client";
import type { ConfidenceLevel, DataOrigin } from "@/server/db/types";
import { recordActivity } from "@/server/repositories/audit";

export interface CompanyCandidate {
  name: string | null;
  domain: string | null;
  websiteUrl: string | null;
  phone: string | null;
  email: string | null;
  description: string | null;
  licensedId: { issuer: string; value: string } | null;
  segmentId: string | null;
  ownerId: string | null;
  locations: { emirate: Emirate | null; city?: string | null; district?: string | null; address?: string | null }[];
}

export interface Provenance {
  origin: DataOrigin;
  runId: string | null;
  sourceUrl: string | null;
  sourceNote: string | null;
  licenceNote: string | null;
  exportAllowed: boolean;
  retrievedAt: Date;
  supportingText: string | null;
  confidence: ConfidenceLevel;
}

export interface IngestResult {
  companyId: string;
  isNew: boolean;
  possibleDuplicates: number;
}

async function findRelated(tx: Tx, organisationId: string, incoming: IncomingCompany): Promise<ExistingCompany[]> {
  const normalised = incoming.name ? normaliseName(incoming.name) : null;
  const companies = await tx
    .selectFrom("companies as c")
    .select(["c.id", "c.name", "c.name_established", "c.canonical_domain"])
    .where("c.organisation_id", "=", organisationId)
    .where("c.merged_into_id", "is", null)
    .where((eb) => {
      const byIdentifier = (kind: "domain" | "phone" | "licensed_provider_id", value: string, issuer = "") => eb.exists(
        eb.selectFrom("company_identifiers as i").select("i.id")
          .whereRef("i.company_id", "=", "c.id")
          .where("i.organisation_id", "=", organisationId)
          .where("i.kind", "=", kind).where("i.issuer", "=", issuer).where("i.value", "=", value));
      return eb.or([
        ...(incoming.domain ? [byIdentifier("domain", incoming.domain)] : []),
        ...(incoming.phone ? [byIdentifier("phone", incoming.phone)] : []),
        ...(incoming.licensedId ? [byIdentifier("licensed_provider_id", incoming.licensedId.value, incoming.licensedId.issuer)] : []),
        // Equality as well: pg_trgm sees no letters in Arabic when the database locale is plain C.
        ...(normalised ? [eb("c.name_normalised", "=", normalised), sql<boolean>`c.name_normalised operator(extensions.%) ${normalised}`] : []),
      ]);
    })
    .orderBy(sql`extensions.similarity(c.name_normalised, ${normalised ?? ""})`, "desc")
    .limit(50)
    .execute();
  if (!companies.length) return [];
  const identifiers = await tx
    .selectFrom("company_identifiers")
    .select(["company_id", "kind", "issuer", "value"])
    .where("organisation_id", "=", organisationId)
    .where("company_id", "in", companies.map((c) => c.id))
    .execute();
  return companies.map((c) => {
    const own = identifiers.filter((i) => i.company_id === c.id);
    return {
      id: c.id, name: c.name, nameEstablished: c.name_established, domain: c.canonical_domain,
      domains: own.filter((i) => i.kind === "domain").map((i) => i.value),
      phones: own.filter((i) => i.kind === "phone").map((i) => i.value),
      licensedIds: own.filter((i) => i.kind === "licensed_provider_id").map(({ issuer, value }) => ({ issuer, value })),
    };
  });
}

/**
 * The only way a company enters the database. Finds or creates it, records
 * where every value came from, and queues uncertain matches for review.
 */
export async function ingestCompany(
  tx: Tx,
  context: { organisationId: string; actorId: string | null },
  candidate: CompanyCandidate,
  provenance: Provenance,
): Promise<IngestResult> {
  const { organisationId, actorId } = context;
  if (!candidate.name && !candidate.domain) throw new Error("A company needs a name or a domain");

  // Similar names cannot be protected by a unique index, so one ingestion per
  // organisation runs at a time. Transactions here are short.
  await sql`select pg_advisory_xact_lock(hashtextextended(${`companies:${organisationId}`}, 0))`.execute(tx);

  const related = await findRelated(tx, organisationId, candidate);
  const outcomes = related.map((existing) => compareCompanies(candidate, existing));
  const order = ["domain", "licensed_provider_id", "name_and_phone"];
  const same = outcomes
    .filter((o) => o.kind === "same")
    .sort((a, b) => order.indexOf(a.reason) - order.indexOf(b.reason))[0];

  let companyId: string;
  let possibleDuplicates = 0;
  if (same) {
    companyId = same.companyId;
    // Fill gaps only. Existing values may have been checked by a person.
    await tx.updateTable("companies").set({
      canonical_domain: sql`coalesce(canonical_domain, ${candidate.domain})`,
      website_url: sql`coalesce(website_url, ${candidate.websiteUrl})`,
      phone: sql`coalesce(phone, ${candidate.phone})`,
      email: sql`coalesce(email, ${candidate.email})`,
      description: sql`coalesce(description, ${candidate.description})`,
      segment_id: sql`coalesce(segment_id, ${candidate.segmentId}::uuid)`,
      ...(candidate.name ? {
        name: sql<string>`case when name_established then name else ${candidate.name} end`,
        name_normalised: sql<string>`case when name_established then name_normalised else ${normaliseName(candidate.name)} end`,
        name_established: true,
      } : {}),
    }).where("organisation_id", "=", organisationId).where("id", "=", companyId).execute();
  } else {
    const displayName = candidate.name ?? candidate.domain!;
    const created = await tx.insertInto("companies").values({
      organisation_id: organisationId, name: displayName, name_established: candidate.name !== null, name_normalised: normaliseName(displayName),
      canonical_domain: candidate.domain, website_url: candidate.websiteUrl, phone: candidate.phone, email: candidate.email,
      description: candidate.description, segment_id: candidate.segmentId, owner_id: candidate.ownerId, created_by: actorId,
    }).returning("id").executeTakeFirstOrThrow();
    companyId = created.id;
    await recordActivity(tx, { organisationId, companyId, actorId, type: "discovered", summary: `Added from ${ORIGIN_LABELS[provenance.origin]}` });

    const possible = outcomes.filter((o) => o.kind === "possible").sort((a, b) => b.similarity - a.similarity).slice(0, 5);
    possibleDuplicates = possible.length;
    if (possible.length) {
      await tx.insertInto("company_duplicate_candidates").values(possible.map((p) => {
        const [a, b] = [companyId, p.companyId].sort() as [string, string];
        return { organisation_id: organisationId, company_a_id: a, company_b_id: b, similarity: p.similarity, reasons: p.reasons };
      })).onConflict((c) => c.columns(["company_a_id", "company_b_id"]).doNothing()).execute();
    }
  }

  const identifiers = [
    ...(candidate.domain ? [{ kind: "domain" as const, issuer: "", value: candidate.domain }] : []),
    ...(candidate.phone ? [{ kind: "phone" as const, issuer: "", value: candidate.phone }] : []),
    ...(candidate.licensedId ? [{ kind: "licensed_provider_id" as const, ...candidate.licensedId }] : []),
  ];
  if (identifiers.length) {
    await tx.insertInto("company_identifiers")
      .values(identifiers.map((i) => ({ ...i, organisation_id: organisationId, company_id: companyId })))
      .onConflict((c) => c.doNothing()).execute();
  }

  const locations = candidate.locations.filter((l) => l.emirate || l.city || l.district || l.address);
  if (locations.length) {
    await tx.insertInto("company_locations").values(locations.map((l) => ({
      organisation_id: organisationId, company_id: companyId, emirate: l.emirate,
      city: l.city ?? null, district: l.district ?? null, address: l.address ?? null,
    }))).onConflict((c) => c.doNothing()).execute();
  }

  const source = await tx.insertInto("company_sources").values({
    organisation_id: organisationId, company_id: companyId, origin: provenance.origin, run_id: provenance.runId,
    source_url: provenance.sourceUrl, source_note: provenance.sourceNote, licence_note: provenance.licenceNote,
    export_allowed: provenance.exportAllowed, retrieved_at: provenance.retrievedAt,
  }).onConflict((c) => c.doNothing()).returning("id").executeTakeFirst();
  // The same source seen again in this run adds no new evidence.
  if (source) {
    const claims: [string, string | null | undefined][] = [
      ["name", candidate.name], ["website", candidate.websiteUrl], ["phone", candidate.phone],
      ["email", candidate.email], ["description", candidate.description],
      ...locations.flatMap((l): [string, string | null | undefined][] => [
        ["emirate", l.emirate ? EMIRATE_NAMES[l.emirate].en : null],
        ["address", [l.address, l.district, l.city].filter(Boolean).join(", ") || null],
      ]),
    ];
    const rows = claims.filter((c): c is [string, string] => Boolean(c[1])).map(([field, value]) => ({
      organisation_id: organisationId, company_id: companyId, source_id: source.id, field, value,
      supporting_text: provenance.supportingText, source_url: provenance.sourceUrl, origin: provenance.origin,
      confidence: provenance.confidence, retrieved_at: provenance.retrievedAt,
    }));
    if (rows.length) await tx.insertInto("company_evidence").values(rows).execute();
  }

  return { companyId, isNew: !same, possibleDuplicates };
}
