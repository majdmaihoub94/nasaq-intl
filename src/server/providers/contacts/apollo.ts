import { z } from "zod";
import { parseRetryAfter, ProviderError, type ProviderErrorKind } from "@/domain/providers/errors";
import { env } from "@/server/env";

/**
 * https://docs.apollo.io/reference/people-api-search and
 * https://docs.apollo.io/reference/people-enrichment. Both take their
 * parameters in the query string. Search costs nothing but hides surnames and
 * email addresses. Enrichment reveals one person and costs credits.
 */
const searchSchema = z.object({ people: z.array(z.unknown()).nullish(), total_entries: z.number().nullish() });
const candidateSchema = z.object({ id: z.string().min(1).max(100), first_name: z.string().max(100).nullish(), title: z.string().max(200).nullish(), has_email: z.union([z.boolean(), z.string()]).nullish() });
const matchSchema = z.object({
  person: z.object({
    id: z.string().max(100).nullish(),
    first_name: z.string().max(100).nullish(),
    last_name: z.string().max(100).nullish(),
    name: z.string().max(200).nullish(),
    title: z.string().max(200).nullish(),
    email: z.string().max(254).nullish(),
    email_status: z.string().nullish(),
    linkedin_url: z.string().max(300).nullish(),
  }).nullish(),
});

const TIMEOUT_MS = 30_000;
/** Search pages hold up to 100 people. The first few by role are enough. */
const SEARCH_PAGE = 25;

export interface ApolloCandidate { id: string; firstName: string | null; title: string | null; hasEmail: boolean }
export interface ApolloPerson { id: string | null; firstName: string | null; lastName: string | null; name: string | null; title: string | null; email: string | null; emailStatus: string | null; linkedinUrl: string | null }

function classify(status: number): ProviderErrorKind {
  // 403 means the key may not use this endpoint. Only a person can change that.
  if (status === 401 || status === 403) return "auth";
  if (status === 402) return "quota";
  if (status === 429) return "rate_limited";
  if (status === 408 || status >= 500) return "transient";
  return "invalid";
}
const MESSAGES: Record<ProviderErrorKind, string> = {
  auth: "Apollo rejected the API key, or the key may not use people search and enrichment", quota: "The Apollo plan has no credits left",
  rate_limited: "Apollo is limiting requests", transient: "Apollo is temporarily unavailable", invalid: "Apollo rejected the request",
};

async function post(path: string, params: [string, string][], signal: AbortSignal): Promise<{ body: unknown; httpStatus: number }> {
  const { APOLLO_API_KEY, APOLLO_API_URL } = env();
  if (!APOLLO_API_KEY) throw new ProviderError("auth", "Apollo is not configured");
  let response: Response;
  let body: unknown;
  try {
    const url = new URL(path, APOLLO_API_URL);
    for (const [k, v] of params) url.searchParams.append(k, v);
    response = await fetch(url, {
      method: "POST", headers: { "x-api-key": APOLLO_API_KEY, "Content-Type": "application/json", "Cache-Control": "no-cache" },
      signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]), redirect: "error",
    });
    body = await response.json().catch(() => null);
  } catch (cause) {
    if (signal.aborted) throw signal.reason;
    throw new ProviderError("transient", "Could not reach Apollo", { cause });
  }
  if (!response.ok) {
    const kind = classify(response.status);
    // Apollo's limits are per hour, so a minute is the shortest sensible wait.
    const retryAfterMs = parseRetryAfter(response.headers.get("retry-after")) ?? (kind === "rate_limited" ? 60_000 : undefined);
    throw new ProviderError(kind, `${MESSAGES[kind]} (HTTP ${response.status})`, { httpStatus: response.status, retryAfterMs });
  }
  return { body, httpStatus: response.status };
}

const unexpected = (httpStatus: number) => new ProviderError("transient", "Apollo returned a response in an unexpected format", { httpStatus });

export const apollo = {
  id: "apollo",
  configurationProblem: () => (env().APOLLO_API_KEY ? null : "Set APOLLO_API_KEY on the web and worker services."),

  /** People at a company domain, best matching the titles first. Free, and without contact details. */
  async search(domain: string, titles: readonly string[], signal: AbortSignal): Promise<{ candidates: ApolloCandidate[]; httpStatus: number }> {
    const params: [string, string][] = [["q_organization_domains_list[]", domain], ["page", "1"], ["per_page", String(SEARCH_PAGE)]];
    for (const title of titles.slice(0, 20)) params.push(["person_titles[]", title]);
    const { body, httpStatus } = await post("/api/v1/mixed_people/api_search", params, signal);
    const parsed = searchSchema.safeParse(body);
    if (!parsed.success) throw unexpected(httpStatus);
    const candidates = (parsed.data.people ?? []).flatMap((raw) => {
      const c = candidateSchema.safeParse(raw);
      if (!c.success) return [];
      return [{ id: c.data.id, firstName: c.data.first_name?.trim() || null, title: c.data.title?.trim() || null, hasEmail: c.data.has_email === true || c.data.has_email === "Yes" }];
    });
    return { candidates, httpStatus };
  },

  /** Reveals one person found by search. Personal emails and phone numbers are not requested. */
  async reveal(id: string, signal: AbortSignal): Promise<{ person: ApolloPerson | null; httpStatus: number }> {
    const { body, httpStatus } = await post("/api/v1/people/match", [["id", id], ["reveal_personal_emails", "false"], ["reveal_phone_number", "false"]], signal);
    const parsed = matchSchema.safeParse(body);
    if (!parsed.success) throw unexpected(httpStatus);
    const p = parsed.data.person;
    if (!p) return { person: null, httpStatus };
    return {
      person: {
        id: p.id ?? null, firstName: p.first_name?.trim() || null, lastName: p.last_name?.trim() || null, name: p.name?.trim() || null, title: p.title?.trim() || null,
        email: p.email?.trim().toLowerCase() || null, emailStatus: p.email_status ?? null, linkedinUrl: p.linkedin_url ?? null,
      },
      httpStatus,
    };
  },
};
