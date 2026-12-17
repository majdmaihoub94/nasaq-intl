import { domainMatches, normaliseUrl, type NormalisedUrl } from "../companies/normalise";
import { nameSimilarity } from "../companies/dedupe";
import { containsTerm, findEmirates, mentionsUae, type Emirate } from "../geography";

/** Directories, portals, job boards and media: useful pages, but never a target company's own site. */
export const DEFAULT_EXCLUDED_DOMAINS = [
  "yellowpages.ae", "yellowpages-uae.com", "yellowpages.com", "connect.ae", "2gis.ae", "2gis.com", "atninfo.com", "dcciinfo.com",
  "yelp.com", "yelp.ae", "tripadvisor.com", "clutch.co", "goodfirms.co", "sortlist.com", "designrush.com", "trustpilot.com",
  "kompass.com", "dnb.com", "zoominfo.com", "crunchbase.com", "rocketreach.co", "apollo.io", "signalhire.com",
  "bayut.com", "propertyfinder.ae", "dubizzle.com", "opensooq.com", "indeed.com", "ae.indeed.com", "bayt.com", "naukrigulf.com",
  "gulftalent.com", "glassdoor.com", "timeoutdubai.com", "timeout.com", "gulfnews.com", "khaleejtimes.com", "thenationalnews.com",
  "constructionweekonline.com", "zawya.com", "arabianbusiness.com", "amazon.ae", "amazon.com", "noon.com", "alibaba.com", "made-in-china.com",
] as const;

export type Decision = "accepted" | "needs_review" | "rejected";

export interface SearchCandidate {
  title: string;
  url: string;
  snippet: string;
  providerScore: number | null;
}

export interface RelevanceContext {
  keywords: string[];
  excludedKeywords: string[];
  emirates: Emirate[];
  excludedDomains: string[];
}

export interface Assessment {
  decision: Decision;
  score: number;
  reasons: string[];
  link: NormalisedUrl | null;
  emirates: Emirate[];
}

const ACCEPT_AT = 60;
const REVIEW_AT = 35;

const LIST_PAGE = /\b(?:top|best)\s+\d+\b|\b\d+\s+(?:best|top|leading)\b|\blist of\b|\bdirectory\b|أفضل\s+\d+|قائمة\s+(?:ب|شركات)/iu;
const JOB_PAGE = /\b(?:jobs?|vacanc(?:y|ies)|salary|hiring)\b|وظائف/iu;
const ARTICLE_PATH = /\/(?:blog|blogs|news|article|articles|press|magazine|insights|tag|category|\d{4}\/\d{2})(?:\/|$)/i;
const PUBLIC_BODY = /\.(?:gov|ac|edu|mil|sch)\.ae$|\.(?:gov|edu|mil|int)$/i;

/** Cheap rules that run before anything costs more money. Each reason is shown to the user. */
export function assessCandidate(candidate: SearchCandidate, context: RelevanceContext): Assessment {
  const link = normaliseUrl(candidate.url);
  const text = `${candidate.title}\n${candidate.snippet}`;
  const emirates = findEmirates(text);
  const reject = (reason: string): Assessment => ({ decision: "rejected", score: 0, reasons: [reason], link, emirates });

  if (!link) return reject("Not a usable web address");
  if (!link.domain) return reject("Social or shared platform, not a company website");
  if (domainMatches(link.hostname, context.excludedDomains)) return reject("Excluded website");
  if (PUBLIC_BODY.test(link.hostname)) return reject("Government or education website");
  if (/\.(?:pdf|docx?|xlsx?|pptx?|zip)$/i.test(new URL(link.url).pathname)) return reject("Document, not a web page");
  if (LIST_PAGE.test(candidate.title)) return reject("List or directory page");
  if (JOB_PAGE.test(candidate.title)) return reject("Job listing");
  const negative = context.excludedKeywords.find((k) => containsTerm(candidate.title, k));
  if (negative) return reject(`Title contains excluded keyword "${negative}"`);

  let score = 0;
  const reasons: string[] = [];
  const phrase = context.keywords.find((k) => containsTerm(text, k));
  if (phrase) {
    score += 35;
    reasons.push(`Mentions "${phrase}"`);
  } else {
    const partial = context.keywords.find((k) => {
      const words = k.split(/\s+/).filter((w) => w.length > 3);
      return words.length > 0 && words.every((w) => containsTerm(text, w));
    });
    if (partial) {
      score += 20;
      reasons.push(`Mentions the words in "${partial}"`);
    } else reasons.push("No target keyword found");
  }

  const uaeAddress = link.hostname.endsWith(".ae") || link.hostname.endsWith(".امارات");
  if (uaeAddress) {
    score += 25;
    reasons.push("UAE web address");
  } else if (mentionsUae(text)) {
    score += 20;
    reasons.push("Mentions the UAE");
  } else reasons.push("No UAE evidence found");

  const matched = emirates.filter((e) => context.emirates.includes(e));
  if (matched.length) {
    score += 15;
    reasons.push("Mentions a target emirate");
  }

  const depth = new URL(link.url).pathname.split("/").filter(Boolean).length;
  if (depth <= 1) score += 10;
  if ((candidate.providerScore ?? 0) >= 0.5) score += 10;

  const mentionedNegative = context.excludedKeywords.find((k) => containsTerm(candidate.snippet, k));
  if (mentionedNegative) {
    score -= 20;
    reasons.push(`Text contains excluded keyword "${mentionedNegative}"`);
  }

  score = Math.max(0, Math.min(100, score));
  let decision: Decision = score >= ACCEPT_AT ? "accepted" : score >= REVIEW_AT ? "needs_review" : "rejected";
  if (decision === "accepted" && ARTICLE_PATH.test(new URL(link.url).pathname)) {
    decision = "needs_review";
    reasons.push("Looks like an article");
  }
  if (decision === "accepted" && !uaeAddress && !matched.length) {
    decision = "needs_review";
    reasons.push("No target emirate or UAE address to confirm the location");
  }
  return { decision, score, reasons, link, emirates };
}

const squash = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/**
 * Finds the part of a page title that matches the domain, such as "Acme" in
 * "Interior Design Dubai | Acme". Null when nothing corresponds, because a
 * marketing headline is not a company name.
 */
export function nameFromTitle(title: string, domain: string): string | null {
  const label = squash(domain.split(".")[0] ?? "");
  if (label.length < 2) return null;
  const segments = title
    .split(/\s+[-–—·•»:~]\s+|\s*\|\s*|:\s+|\s*[–—]\s*/u)
    .map((s) => s.replace(/^(?:welcome to|home|about us)\s*/iu, "").trim())
    .filter((s) => s.length >= 2 && s.length <= 60);
  const matches = segments.filter((s) => {
    const compact = squash(s);
    if (compact.length < 2) return false;
    return (
      compact.includes(label) ||
      (compact.length >= 4 && label.includes(compact)) ||
      nameSimilarity(compact, label) >= 0.5
    );
  });
  return matches.sort((a, b) => a.length - b.length)[0] ?? null;
}
