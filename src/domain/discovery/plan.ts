import { EMIRATE_NAMES, type Emirate } from "../geography";

export type Language = "en" | "ar";
export type SearchDepth = "basic" | "advanced";

export interface PlanInput {
  keywords: { en: string[]; ar: string[] };
  languages: Language[];
  emirates: Emirate[];
  city: string | null;
  district: string | null;
  maxQueries: number;
  /** Where to start in the full list, so repeat runs cover new combinations. */
  offset: number;
}

export interface PlannedQuery {
  query: string;
  language: Language;
}

export interface QueryPlan {
  queries: PlannedQuery[];
  /** Every keyword, place and language combination, before the query limit. */
  totalCombinations: number;
}

export const isArabic = (text: string) => /[؀-ۿ]/.test(text);

/** Expands keywords and places into search queries. Keyword changes slowest, so any cut-off still covers every emirate. */
export function planQueries(input: PlanInput): QueryPlan {
  const all: PlannedQuery[] = [];
  const seen = new Set<string>();
  const longest = Math.max(0, ...input.languages.map((l) => input.keywords[l].length));
  for (let k = 0; k < longest; k++) {
    for (const emirate of input.emirates) {
      for (const language of input.languages) {
        const keyword = input.keywords[language][k]?.trim();
        if (!keyword) continue;
        const place = EMIRATE_NAMES[emirate][language];
        const country = language === "ar" ? "الإمارات" : "UAE";
        const parts = [keyword, input.district, input.city, place, country].map((p) => p?.trim()).filter((p): p is string => Boolean(p));
        // "Dubai" as both city and emirate would be repeated.
        const query = parts.filter((p, i) => parts.findIndex((q) => q.toLowerCase() === p.toLowerCase()) === i).join(" ");
        const key = query.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        all.push({ query, language });
      }
    }
  }
  const total = all.length;
  const count = Math.min(input.maxQueries, total);
  const start = total ? input.offset % total : 0;
  return { queries: Array.from({ length: count }, (_, i) => all[(start + i) % total]!), totalCombinations: total };
}

export const CREDITS_PER_SEARCH: Record<SearchDepth, number> = { basic: 1, advanced: 2 };

export function estimateRun(queryCount: number, depth: SearchDepth, unitCostUsd: number) {
  const credits = queryCount * CREDITS_PER_SEARCH[depth];
  return { credits, costUsd: credits * unitCostUsd };
}
