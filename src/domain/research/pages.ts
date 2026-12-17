import { normaliseUrl } from "../companies/normalise";
import type { Robots } from "./robots";

export type PageKind = "home" | "about" | "services" | "portfolio" | "project" | "contact" | "team" | "news" | "careers";
export interface PlannedPage { kind: PageKind; url: string }

/** In the order they are worth paying for. */
const SECTIONS: [PageKind, RegExp][] = [
  ["about", /^(?:about|about-?us|who-we-are|our-story|company|profile|overview|من-نحن|عن-الشركة)$/u],
  ["services", /^(?:services?|our-services|what-we-do|solutions?|expertise|capabilities|خدماتنا|الخدمات)$/u],
  ["portfolio", /^(?:portfolio|projects?|our-projects|our-work|works?|case-studies|gallery|developments?|communities|properties|مشاريعنا|المشاريع|أعمالنا)$/u],
  ["contact", /^(?:contact|contact-?us|get-in-touch|locations?|اتصل-بنا|تواصل-معنا)$/u],
  ["team", /^(?:team|our-team|people|leadership|management|meet-the-team|فريقنا|فريق-العمل)$/u],
  ["news", /^(?:news|media|press|announcements|latest-news|media-cent(?:er|re)|blog|insights|أخبار|الأخبار)$/u],
  ["careers", /^(?:careers?|jobs|join-us|vacancies|وظائف|الوظائف)$/u],
];
const NOT_A_PAGE = /\.(?:pdf|docx?|xlsx?|pptx?|zip|rar|jpe?g|png|gif|webp|svg|mp4|mp3|xml|json|css|js|ics)$/i;
const PRIVATE = /(?:^|\/)(?:wp-admin|wp-login|login|signin|register|account|cart|checkout|admin|search|feed|tag|author|privacy[^/]*|terms[^/]*|cookie[^/]*)(?:\/|$)/i;

const pathParts = (url: URL) => {
  const parts = url.pathname.split("/").filter(Boolean).map((p) => {
    try {
      return decodeURIComponent(p).toLowerCase().replace(/\.(?:html?|php|aspx?)$/, "").replace(/[_\s]+/g, "-");
    } catch {
      return p.toLowerCase();
    }
  });
  // /en/about and /ar/about are the same section.
  return /^(?:en|ar)(?:-[a-z]{2})?$/.test(parts[0] ?? "") ? parts.slice(1) : parts;
};

/** A page on the company's own site, over the usual ports. Anything else is never requested. */
export function ownPage(input: string, domain: string): URL | null {
  const link = normaliseUrl(input);
  if (!link || link.domain !== domain) return null;
  const url = new URL(link.url);
  return url.port ? null : url;
}

/** Chooses which pages to read. The list of links came from the website, so every one is checked. */
export function planPages(homepage: string, links: string[], domain: string, limit: number, robots: Pick<Robots, "allows">): PlannedPage[] {
  const home = ownPage(homepage, domain);
  if (!home) return [];
  const allowed = (url: URL) => robots.allows(`${url.pathname}${url.search}`);
  const seen = new Set<string>();
  const key = (url: URL) => `${url.hostname.replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "")}`.toLowerCase();
  const chosen: PlannedPage[] = [];
  const take = (kind: PageKind, url: URL) => {
    if (chosen.length >= limit || seen.has(key(url))) return;
    seen.add(key(url));
    chosen.push({ kind, url: url.toString() });
  };
  if (allowed(home)) take("home", home);

  const candidates = links.slice(0, 5_000).flatMap((link) => {
    const url = ownPage(link, domain);
    if (!url || url.search || NOT_A_PAGE.test(url.pathname) || PRIVATE.test(url.pathname) || !allowed(url)) return [];
    return [{ url, parts: pathParts(url) }];
  }).filter((c) => c.parts.length > 0)
    // The shallowest, shortest address is usually the section itself. The last comparison keeps the order fixed.
    .sort((a, b) => a.parts.length - b.parts.length || a.url.pathname.length - b.url.pathname.length || (a.url.href < b.url.href ? -1 : 1));

  for (const [kind, pattern] of SECTIONS) {
    const match = candidates.find((c) => pattern.test(c.parts.at(-1)!) && !seen.has(key(c.url)));
    if (match) take(kind, match.url);
  }
  // What is left goes to individual projects, which carry the buying signals.
  const portfolio = SECTIONS.find(([kind]) => kind === "portfolio")![1];
  for (const c of candidates) if (c.parts.length >= 2 && portfolio.test(c.parts.at(-2)!)) take("project", c.url);
  return chosen;
}
