import { normaliseName } from "./normalise";

export interface IncomingCompany {
  name: string | null;
  domain: string | null;
  phone: string | null;
  licensedId: { issuer: string; value: string } | null;
}

export interface ExistingCompany {
  id: string;
  name: string;
  nameEstablished: boolean;
  domain: string | null;
  domains: string[];
  phones: string[];
  licensedIds: { issuer: string; value: string }[];
}

export type MatchOutcome =
  | { kind: "same"; companyId: string; reason: "domain" | "licensed_provider_id" | "name_and_phone" }
  | { kind: "possible"; companyId: string; similarity: number; reasons: string[] }
  | { kind: "none" };

export const NAME_SIMILARITY_THRESHOLD = 0.62;

/** Trigram similarity, defined the same way as PostgreSQL's pg_trgm. */
export function nameSimilarity(a: string, b: string): number {
  const grams = (text: string) => {
    const set = new Set<string>();
    for (const word of text.split(" ").filter(Boolean)) {
      const padded = `  ${word} `;
      for (let i = 0; i < padded.length - 2; i++) set.add(padded.slice(i, i + 3));
    }
    return set;
  };
  const x = grams(a);
  const y = grams(b);
  if (!x.size || !y.size) return 0;
  let shared = 0;
  for (const g of x) if (y.has(g)) shared++;
  return shared / (x.size + y.size - shared);
}

/**
 * Compares an incoming record with one existing company.
 *
 * "same" is reserved for evidence that cannot reasonably belong to two
 * companies. Everything else is "possible" and goes to a person.
 */
export function compareCompanies(incoming: IncomingCompany, existing: ExistingCompany): MatchOutcome {
  if (incoming.domain && existing.domains.includes(incoming.domain)) {
    return { kind: "same", companyId: existing.id, reason: "domain" };
  }
  const id = incoming.licensedId;
  if (id && existing.licensedIds.some((l) => l.issuer === id.issuer && l.value === id.value)) {
    return { kind: "same", companyId: existing.id, reason: "licensed_provider_id" };
  }

  const a = incoming.name ? normaliseName(incoming.name) : null;
  const b = existing.nameEstablished ? normaliseName(existing.name) : null;
  const similarity = a && b ? (a === b ? 1 : nameSimilarity(a, b)) : 0;
  const samePhone = incoming.phone !== null && existing.phones.includes(incoming.phone);

  // Re-importing a row without a website. The same name and the same phone
  // with no website on the incoming side leaves nothing to tell them apart.
  if (samePhone && similarity === 1 && !incoming.domain) {
    return { kind: "same", companyId: existing.id, reason: "name_and_phone" };
  }

  const reasons: string[] = [];
  if (samePhone) reasons.push("Same phone number");
  if (similarity === 1) reasons.push("Same name");
  else if (similarity >= NAME_SIMILARITY_THRESHOLD) reasons.push("Similar name");
  if (!reasons.length) return { kind: "none" };
  if (incoming.domain && existing.domain) reasons.push("Different websites");
  return { kind: "possible", companyId: existing.id, similarity: Math.max(similarity, samePhone ? 0.5 : 0), reasons };
}
