import { z } from "zod";
import { parseRetryAfter, ProviderError, type ProviderErrorKind } from "@/domain/providers/errors";
import { env } from "@/server/env";

/** https://docs.firecrawl.dev/api-reference/v2-introduction. Unknown fields are ignored. */
const mapSchema = z.object({ success: z.literal(true), links: z.array(z.unknown()) });
const linkSchema = z.object({ url: z.string().min(1).max(2048) });
const scrapeSchema = z.object({
  success: z.literal(true),
  data: z.object({
    markdown: z.string().nullish(),
    metadata: z.object({ title: z.union([z.string(), z.array(z.string())]).nullish(), statusCode: z.number().nullish(), sourceURL: z.string().nullish(), url: z.string().nullish() }).nullish(),
  }),
});
const errorSchema = z.object({ code: z.string().nullish() });

const SCRAPE_TIMEOUT_MS = 45_000;
const MAX_MARKDOWN = 24_000;

export interface ScrapedPage {
  /** Where the request ended up after redirects. */
  url: string;
  title: string | null;
  text: string;
  /** What the website answered. Firecrawl charges for an error page too. */
  statusCode: number | null;
}

function classify(status: number, code: string | null | undefined): ProviderErrorKind {
  if (status === 401) return "auth";
  // With a code, the refusal is about this website. Without one, it is about the key.
  if (status === 403) return code ? "invalid" : "auth";
  if (status === 402) return "quota";
  if (status === 429) return "rate_limited";
  if (status === 408 || status >= 500) return "transient";
  return "invalid";
}
const MESSAGES: Record<ProviderErrorKind, string> = {
  auth: "Firecrawl rejected the API key", quota: "The Firecrawl plan has no credits left", rate_limited: "Firecrawl is limiting requests",
  transient: "Firecrawl could not read the page in time", invalid: "Firecrawl cannot read this page",
};

async function post(path: string, body: unknown, timeoutMs: number, signal: AbortSignal): Promise<{ body: unknown; httpStatus: number }> {
  const { FIRECRAWL_API_KEY, FIRECRAWL_API_URL } = env();
  if (!FIRECRAWL_API_KEY) throw new ProviderError("auth", "Firecrawl is not configured");
  let response: Response;
  let parsed: unknown;
  try {
    response = await fetch(new URL(path, FIRECRAWL_API_URL), {
      method: "POST",
      headers: { Authorization: `Bearer ${FIRECRAWL_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
      redirect: "error",
    });
    parsed = await response.json().catch(() => null);
  } catch (cause) {
    if (signal.aborted) throw signal.reason;
    throw new ProviderError("transient", "Could not reach Firecrawl", { cause });
  }
  if (!response.ok) {
    const kind = classify(response.status, errorSchema.safeParse(parsed).data?.code);
    throw new ProviderError(kind, `${MESSAGES[kind]} (HTTP ${response.status})`, { httpStatus: response.status, retryAfterMs: parseRetryAfter(response.headers.get("retry-after")) });
  }
  return { body: parsed, httpStatus: response.status };
}

const unexpected = (httpStatus: number) => new ProviderError("transient", "Firecrawl returned a response in an unexpected format", { httpStatus });

export const firecrawl = {
  id: "firecrawl",
  creditsPerRequest: 1,
  configurationProblem: () => (env().FIRECRAWL_API_KEY ? null : "Set FIRECRAWL_API_KEY on the web and worker services."),

  /** Finds the pages of a website. */
  async map(url: string, signal: AbortSignal): Promise<{ links: string[]; httpStatus: number }> {
    const { body, httpStatus } = await post("/v2/map", { url, includeSubdomains: false, ignoreQueryParameters: true, limit: 500, timeout: 30_000 }, 40_000, signal);
    const parsed = mapSchema.safeParse(body);
    if (!parsed.success) throw unexpected(httpStatus);
    return { links: parsed.data.links.flatMap((l) => linkSchema.safeParse(l).data?.url ?? []), httpStatus };
  },

  async scrape(url: string, options: { mainContentOnly: boolean }, signal: AbortSignal): Promise<{ page: ScrapedPage; httpStatus: number }> {
    const { body, httpStatus } = await post("/v2/scrape", {
      url, formats: ["markdown"], onlyMainContent: options.mainContentOnly, timeout: SCRAPE_TIMEOUT_MS,
      // Read now, so the retrieval date is true.
      maxAge: 0,
      // A website that turns away ordinary requests is left alone.
      proxy: "basic",
      // Parsing a PDF is charged per page.
      parsers: [], blockAds: true, removeBase64Images: true, skipTlsVerification: false,
    }, SCRAPE_TIMEOUT_MS + 15_000, signal);
    const parsed = scrapeSchema.safeParse(body);
    if (!parsed.success) throw unexpected(httpStatus);
    const { markdown, metadata } = parsed.data.data;
    const title = Array.isArray(metadata?.title) ? metadata.title[0] : metadata?.title;
    return {
      page: { url: metadata?.url ?? metadata?.sourceURL ?? url, title: title?.trim().slice(0, 300) || null, text: (markdown ?? "").replace(/\0/g, "").slice(0, MAX_MARKDOWN), statusCode: metadata?.statusCode ?? null },
      httpStatus,
    };
  },
};
