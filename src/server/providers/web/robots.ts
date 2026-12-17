import { ProviderError } from "@/domain/providers/errors";
import { parseRobots, type Robots } from "@/domain/research/robots";
import { env } from "@/server/env";
import { safeFetchText, UnsafeAddress } from "./safe-fetch";

const USER_AGENT = "NasaqResearchBot/1.0";

/**
 * Asks the website what may be read. Firecrawl's documentation does not say
 * whether a single-page request checks robots.txt, so it is checked here, which
 * also finds a dead website before any credit is spent.
 */
export async function fetchRobots(websiteUrl: string, signal: AbortSignal): Promise<Robots> {
  const target = new URL("/robots.txt", websiteUrl);
  const testUrl = env().ROBOTS_TEST_URL;
  let response: { status: number; text: string };
  try {
    if (testUrl) {
      const local = await fetch(new URL(`/robots?host=${encodeURIComponent(target.hostname)}`, testUrl), { signal });
      response = { status: local.status, text: await local.text() };
    } else response = await safeFetchText(target.toString(), { signal, maxBytes: 500 * 1024, timeoutMs: 15_000, userAgent: USER_AGENT });
  } catch (cause) {
    if (signal.aborted) throw signal.reason;
    if (cause instanceof UnsafeAddress) throw new ProviderError("invalid", `This website cannot be read. ${cause.message}.`, { cause });
    if ((cause as { code?: string }).code === "ENOTFOUND") throw new ProviderError("invalid", "The website address does not exist", { cause });
    throw new ProviderError("transient", "The website did not answer", { cause });
  }
  // RFC 9309: a missing file allows everything, a server error allows nothing.
  if (response.status >= 500 || response.status === 429) throw new ProviderError("transient", `The website could not say what may be read (HTTP ${response.status})`, { httpStatus: response.status });
  return parseRobots(response.status >= 200 && response.status < 300 ? response.text : "");
}
