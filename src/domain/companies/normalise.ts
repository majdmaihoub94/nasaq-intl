import { parsePhoneNumberFromString } from "libphonenumber-js";
import { parse } from "tldts";

/** Sites that host other organisations' profiles. Their domain never identifies a company. */
export const SHARED_PLATFORMS = [
  "facebook.com", "instagram.com", "linkedin.com", "twitter.com", "x.com", "tiktok.com", "youtube.com", "pinterest.com",
  "wa.me", "whatsapp.com", "t.me", "linktr.ee", "google.com", "goo.gl", "bit.ly", "behance.net", "houzz.com", "medium.com",
  "wikipedia.org", "reddit.com", "quora.com",
] as const;

export interface NormalisedUrl {
  url: string;
  hostname: string;
  /** Registrable domain, or null when the host cannot identify one company. */
  domain: string | null;
  isSharedPlatform: boolean;
}

/** Parses without making any request. Returns null for anything that is not a public web address. */
export function normaliseUrl(input: string): NormalisedUrl | null {
  const trimmed = input.trim();
  if (!trimmed || trimmed.length > 2048 || /\s/.test(trimmed)) return null;
  const scheme = /^([a-z][a-z0-9+.-]*):(?!\d+(?:\/|$))/i.exec(trimmed);
  if (scheme && !/^https?$/i.test(scheme[1]!)) return null;
  let url: URL;
  try {
    url = new URL(scheme ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  // Private suffixes make tenant.wixsite.com its own domain instead of wixsite.com.
  const parts = parse(hostname, { allowPrivateDomains: true });
  if (parts.isIp || !parts.domain || (!parts.isIcann && !parts.isPrivate)) return null;
  const isSharedPlatform = (SHARED_PLATFORMS as readonly string[]).includes(parts.domain);
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|gclid|fbclid|mc_|srsltid)/i.test(key)) url.searchParams.delete(key);
  }
  return { url: url.toString(), hostname, domain: isSharedPlatform ? null : parts.domain, isSharedPlatform };
}

/** Matches a domain or any of its subdomains. */
export function domainMatches(hostname: string, list: Iterable<string>): boolean {
  for (const entry of list) {
    const blocked = entry.toLowerCase().replace(/^\*?\./, "");
    if (hostname === blocked || hostname.endsWith(`.${blocked}`)) return true;
  }
  return false;
}

const LEGAL_FORMS = new Set([
  "llc", "l.l.c", "fze", "fzco", "fzc", "fz", "fzllc", "ltd", "limited", "inc", "est", "establishment", "pjsc", "psc", "pvt",
  "co", "company", "corp", "corporation", "dmcc", "wll", "sole", "proprietorship", "spc", "the", "ذ.م.م", "ذمم", "شركة", "مؤسسة",
]);

/** Comparison key for a company name. Never displayed. */
export function normaliseName(name: string): string {
  const base = name
    .normalize("NFKD")
    .replace(/[̀-ًͯ-ٰٟـ]/g, "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/&/g, " and ")
    .replace(/(?<=\p{L})\.(?=\p{L})/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  const legal = new Set([...LEGAL_FORMS].map((f) => f.replace(/\./g, "").replace(/ة/g, "ه")));
  const words = base.split(" ").filter((w) => w && !legal.has(w));
  return words.join(" ") || base || name.trim().toLowerCase();
}

/** E.164, reading local numbers as UAE. Null when not a valid number. */
export function normalisePhone(input: string): string | null {
  const parsed = parsePhoneNumberFromString(input, "AE");
  return parsed?.isValid() ? parsed.number : null;
}

export function normaliseEmail(input: string): string | null {
  const value = input.trim().toLowerCase();
  return value.length <= 254 && /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[a-z؀-ۿ]{2,}$/.test(value) ? value : null;
}
