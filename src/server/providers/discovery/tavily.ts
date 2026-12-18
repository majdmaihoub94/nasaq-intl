import { z } from "zod";
import { CREDITS_PER_SEARCH } from "@/domain/discovery/plan";
import { parseRetryAfter, ProviderError, type ProviderErrorKind } from "@/domain/providers/errors";
import { env } from "@/server/env";
import type { DiscoveryProvider } from "./types";

/**
 * https://docs.tavily.com/documentation/api-reference/endpoint/search
 * Unknown fields are ignored. Malformed individual results are skipped.
 */
const responseSchema = z.object({
  results: z.array(z.unknown()),
  usage: z.object({ credits: z.number().nonnegative() }).nullish(),
  request_id: z.string().nullish(),
});
const itemSchema = z.object({
  title: z.string().nullish(),
  url: z.string().min(1),
  content: z.string().nullish(),
  score: z.number().nullish(),
});

const TIMEOUT_MS = 30_000;
const MAX_SNIPPET = 500;

function classify(status: number): ProviderErrorKind {
  if (status === 401 || status === 403) return "auth";
  if (status === 432 || status === 433) return "quota";
  if (status === 429) return "rate_limited";
  if (status === 434 || status === 408 || status >= 500) return "transient";
  return "invalid";
}

const MESSAGES: Record<ProviderErrorKind, string> = {
  auth: "Tavily rejected the API key",
  quota: "The Tavily plan or pay-as-you-go limit has been reached",
  rate_limited: "Tavily is limiting requests",
  transient: "Tavily is temporarily unavailable",
  invalid: "Tavily rejected the request",
};

export const tavily: DiscoveryProvider = {
  id: "tavily",
  operation: "search",
  maxResultsPerRequest: 20,

  configurationProblem() {
    return env().TAVILY_API_KEY ? null : "Set TAVILY_API_KEY on the web and worker services.";
  },

  estimateCredits: (depth) => CREDITS_PER_SEARCH[depth],

  async search(request, signal) {
    const { TAVILY_API_KEY, TAVILY_PROJECT, TAVILY_API_URL } = env();
    if (!TAVILY_API_KEY) throw new ProviderError("auth", "Tavily is not configured");

    let response: Response;
    let body: unknown;
    try {
      response = await fetch(new URL("/search", TAVILY_API_URL), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${TAVILY_API_KEY}`,
          "Content-Type": "application/json",
          ...(TAVILY_PROJECT ? { "X-Project-ID": TAVILY_PROJECT } : {}),
        },
        body: JSON.stringify({
          query: request.query,
          search_depth: request.depth,
          topic: "general",
          max_results: Math.min(request.maxResults, this.maxResultsPerRequest),
          country: "united arab emirates",
          language: request.language,
          // Documented maximum of 150. The full list is applied again to the results.
          exclude_domains: request.excludedDomains.slice(0, 150),
          ...(request.includedDomains?.length ? { include_domains: request.includedDomains.slice(0, 300) } : {}),
          ...(request.timeRange ? { time_range: request.timeRange } : {}),
          include_answer: false,
          include_raw_content: false,
          include_usage: true,
        }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
        redirect: "error",
      });
      body = await response.json().catch(() => null);
    } catch (cause) {
      // Cancellation is the caller's decision, not a provider failure.
      if (signal.aborted) throw signal.reason;
      throw new ProviderError("transient", "Could not reach Tavily", { cause });
    }

    if (!response.ok) {
      const kind = classify(response.status);
      throw new ProviderError(kind, `${MESSAGES[kind]} (HTTP ${response.status})`, {
        httpStatus: response.status,
        retryAfterMs: parseRetryAfter(response.headers.get("retry-after")),
      });
    }
    const parsed = responseSchema.safeParse(body);
    if (!parsed.success) {
      throw new ProviderError("transient", "Tavily returned a response in an unexpected format", { httpStatus: response.status });
    }
    return {
      items: parsed.data.results.flatMap((raw) => {
        const item = itemSchema.safeParse(raw);
        if (!item.success) return [];
        return [{
          title: (item.data.title ?? "").slice(0, 300),
          url: item.data.url,
          snippet: (item.data.content ?? "").slice(0, request.snippetLength ?? MAX_SNIPPET),
          score: item.data.score ?? null,
        }];
      }),
      actualCredits: parsed.data.usage?.credits ?? null,
      requestId: parsed.data.request_id ?? null,
      httpStatus: response.status,
    };
  },
};
