import { fold } from "./evidence";

/**
 * What search engines hold about a company beyond its own website: news,
 * directories and social media. A company's website is often years old. These
 * excerpts are usually the latest public signal of what it is doing.
 */

export const SOCIAL_SITES = ["instagram.com", "facebook.com", "x.com", "twitter.com", "youtube.com", "tiktok.com", "linkedin.com"] as const;
/** Kept as links for a person to open. Their text is never stored or read. */
const LINK_ONLY = ["linkedin.com"];

export type PresenceKind = "web_mention" | "social";
export type Origin = "website" | "public_web";
export const originOf = (kind: string): Origin => (kind === "web_mention" || kind === "social" ? "public_web" : "website");

export interface PresenceQuery { query: string; depth: "basic" | "advanced"; maxResults: number; includedDomains?: string[]; excludedDomains: string[]; timeRange?: "year" }
export interface PresenceResult { title: string; url: string; snippet: string }
export interface Mention { kind: PresenceKind; url: string; title: string; text: string; linkOnly: boolean }

const LEGAL = /\b(?:l\s?l\s?c|fz\s?llc|fz\s?co|fze|fz|llc|co|company|est|establishment|inc|ltd|limited|plc|wll|sole proprietorship)\b|ش\s?ذ\s?م\s?م|ذ\s?م\s?م|م\s?م\s?ح/gu;
/** The name without its legal form, as people write it in posts and articles. */
export const coreName = (name: string) => fold(fold(name).replace(LEGAL, " "));
const hostOf = (url: string) => {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.hostname.toLowerCase().replace(/^www\./, "") : null;
  } catch {
    return null;
  }
};
const onSite = (host: string, site: string) => host === site || host.endsWith(`.${site}`);

/**
 * A name to search by when no one has confirmed one yet: the part of the home
 * page's title or first heading that matches the domain, such as "Acorn
 * Studio" for acornstudio.ae. Anything else could be another company's name.
 */
export function nameFromHomePage(page: { title: string | null; text: string | null }, domain: string): string | null {
  const label = fold(domain.split(".")[0] ?? "").replace(/\s/g, "");
  if (label.length < 4) return null;
  const heading = /^#{1,2}\s+(.+)$/m.exec(page.text ?? "")?.[1] ?? "";
  for (const candidate of [page.title ?? "", heading].flatMap((t) => t.split(/\s[|–—:-]\s|\s·\s/))) {
    const compact = coreName(candidate).replace(/\s/g, "");
    if (compact.length >= 4 && candidate.length <= 80 && (label.includes(compact) || compact.includes(label))) return candidate.trim();
  }
  return null;
}

/** Two searches: recent mentions anywhere but the company's own site and social media, then its social media. */
export function presenceQueries(company: { name: string; named: boolean; domain: string }): PresenceQuery[] {
  const name = company.named ? coreName(company.name) : "";
  // A name of one short word finds every other company that uses it.
  const term = name.replace(/\s/g, "").length >= 4 ? `"${company.name.trim()}"` : `"${company.domain}"`;
  return [
    { query: term, depth: "advanced", maxResults: 10, excludedDomains: [company.domain, ...SOCIAL_SITES], timeRange: "year" },
    { query: term, depth: "basic", maxResults: 10, includedDomains: [...SOCIAL_SITES], excludedDomains: [company.domain] },
  ];
}

/**
 * Keeps the results that are about this company: they name it, or point to
 * its domain. Results are third-party text, so this check is the code's, not
 * the model's.
 */
export function selectMentions(results: PresenceResult[], company: { name: string; named: boolean; domain: string }, limit: number): Mention[] {
  const name = company.named ? coreName(company.name) : "";
  const compact = name.replace(/\s/g, "");
  const label = fold(company.domain.split(".")[0] ?? "").replace(/\s/g, "");
  const has = (text: string, needle: string) => needle.length >= 4 && ` ${text} `.includes(` ${needle} `);
  const seen = new Set<string>();
  const chosen: Mention[] = [];
  for (const r of results) {
    const host = hostOf(r.url);
    if (!host || onSite(host, company.domain)) continue;
    const key = r.url.replace(/[?#].*$/, "").replace(/\/+$/, "").toLowerCase();
    if (seen.has(key)) continue;
    const words = fold(`${r.title} ${r.snippet}`);
    const address = fold(decodeURIComponentSafe(r.url));
    const about = (name.length >= 4 && has(words, name)) || has(address, compact) || has(address, label) || has(words, label);
    if (!about) continue;
    seen.add(key);
    const social = SOCIAL_SITES.some((s) => onSite(host, s));
    const linkOnly = LINK_ONLY.some((s) => onSite(host, s));
    chosen.push({ kind: social ? "social" : "web_mention", url: r.url, title: linkOnly ? "" : r.title.trim(), text: linkOnly ? "" : r.snippet.trim(), linkOnly });
    if (chosen.length >= limit) break;
  }
  return chosen;
}

function decodeURIComponentSafe(url: string) {
  try {
    return decodeURIComponent(url);
  } catch {
    return url;
  }
}
