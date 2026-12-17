/** Rules for people at a company. Pure. */

/** Roles that usually decide on, or specify, automation. */
export const DECISION_ROLE = /\b(?:owner|founder|ceo|coo|cto|md|chief|managing|director|partner|principal|head|president|general manager|(?:project|design|procurement|development|technical|facilities|operations) manager)\b|مدير|رئيس|مؤسس/iu;
export const isDecisionRole = (title: string | null | undefined) => Boolean(title && DECISION_ROLE.test(title));

export const EMAIL_CHECKS = ["valid", "invalid", "accept_all", "webmail", "disposable", "unknown"] as const;
export type EmailCheck = (typeof EMAIL_CHECKS)[number];
export type EmailOrigin = "provider" | "guessed" | "manual" | "website";
export type EmailStatus = "verified" | "unverified" | "invalid" | "unknown";

/** Only a verifier saying the mailbox exists makes an address verified. */
export const statusFromCheck = (check: EmailCheck): EmailStatus => (check === "valid" ? "verified" : check === "invalid" ? "invalid" : "unverified");

/**
 * What a provider's answer lets us record. A guessed address never arrives
 * verified, whatever the provider says about it: it becomes verified only
 * when our own check of it succeeds.
 */
export function providerEmail(answer: { origin: "provider" | "guessed"; check: EmailCheck | null; checkedAt: Date | null }): { status: EmailStatus; check: EmailCheck | null; checkedAt: Date | null } {
  if (answer.origin === "guessed" || !answer.check || !answer.checkedAt) return { status: "unverified", check: null, checkedAt: null };
  return { status: statusFromCheck(answer.check), check: answer.check, checkedAt: answer.checkedAt };
}

/** Apollo's own word on an address. Only "verified" means it was found rather than built from a pattern. */
export const apolloOrigin = (status: string | null | undefined): "provider" | "guessed" => (status === "verified" ? "provider" : "guessed");
/** Hunter marks addresses built from the company's pattern as inferred. */
export const hunterOrigin = (provenance: string | null | undefined): "provider" | "guessed" => (provenance === "inferred" ? "guessed" : "provider");

/** A person's public LinkedIn profile, in one form. Anything else is refused. */
export function normaliseLinkedin(input: string | null | undefined): string | null {
  if (!input) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
  } catch {
    return null;
  }
  if (!/^([a-z]{2,3}\.)?linkedin\.com$/i.test(url.hostname)) return null;
  const slug = /^\/in\/([^/?#\s]+)\/?$/.exec(url.pathname)?.[1];
  // Profile addresses ignore case, so one spelling lets a person be recognised again.
  return slug ? `https://www.linkedin.com/in/${slug.toLowerCase()}/` : null;
}

/** A search on LinkedIn for a person to open by hand. Nothing is fetched. */
export const linkedinPeopleSearch = (keywords: string) => `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(keywords.trim().replace(/\s+/g, " "))}`;
export const linkedinCompanySearch = (name: string) => `https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(name.trim().replace(/\s+/g, " "))}`;

export const fullName = (first: string | null | undefined, last: string | null | undefined) => [first, last].map((p) => p?.trim()).filter(Boolean).join(" ") || null;

/** Keys that recognise the same person when a search finds them again. */
export const contactKeys = (c: { email: string | null; fullName: string | null }) => ({
  email: c.email?.trim().toLowerCase() || null,
  name: c.fullName ? c.fullName.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim() : null,
});
