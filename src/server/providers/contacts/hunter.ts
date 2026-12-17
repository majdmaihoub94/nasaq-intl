import { z } from "zod";
import { EMAIL_CHECKS, type EmailCheck } from "@/domain/contacts";
import { parseRetryAfter, ProviderError, type ProviderErrorKind } from "@/domain/providers/errors";
import { env } from "@/server/env";

/**
 * https://hunter.io/api-documentation/v2. Unknown fields are ignored and
 * malformed entries skipped. Hunter reports the credits it charged in the
 * X-Credits-Used header.
 */
const domainSchema = z.object({ data: z.object({ emails: z.array(z.unknown()).nullish(), pattern: z.string().nullish(), accept_all: z.boolean().nullish() }) });
const emailSchema = z.object({
  value: z.string().min(3).max(254),
  type: z.string().nullish(),
  provenance: z.string().nullish(),
  confidence: z.number().nullish(),
  first_name: z.string().max(100).nullish(),
  last_name: z.string().max(100).nullish(),
  position: z.string().max(200).nullish(),
  seniority: z.string().nullish(),
  department: z.string().nullish(),
  linkedin: z.string().max(300).nullish(),
  phone_number: z.string().max(60).nullish(),
  verification: z.object({ date: z.string().nullish(), status: z.string().nullish() }).nullish(),
  sources: z.array(z.object({ uri: z.string().nullish() }).loose()).nullish(),
});
const verifySchema = z.object({ data: z.object({ status: z.string(), score: z.number().nullish(), accept_all: z.boolean().nullish() }) });

const TIMEOUT_MS = 30_000;
/** The verifier may answer 202 while it works. Hunter counts the repeats as one request. */
const VERIFY_POLLS = 3;
const VERIFY_WAIT_MS = 8_000;

export interface HunterPerson {
  email: string;
  /** Personal or generic, such as info@. */
  personal: boolean;
  inferred: boolean;
  confidence: number | null;
  firstName: string | null;
  lastName: string | null;
  position: string | null;
  linkedin: string | null;
  phone: string | null;
  check: EmailCheck | null;
  checkedAt: Date | null;
  sourceUrl: string | null;
}

function classify(status: number): ProviderErrorKind {
  if (status === 401) return "auth";
  // Hunter answers 403 when requests come too fast, and 429 when the plan is used up.
  if (status === 403) return "rate_limited";
  if (status === 429) return "quota";
  if (status === 222 || status === 408 || status >= 500) return "transient";
  return "invalid";
}
const MESSAGES: Record<ProviderErrorKind, string> = {
  auth: "Hunter rejected the API key", quota: "The Hunter plan has no searches or verifications left", rate_limited: "Hunter is limiting requests",
  transient: "Hunter is temporarily unavailable", invalid: "Hunter cannot answer this request",
};

async function get(path: string, params: Record<string, string>, signal: AbortSignal): Promise<{ body: unknown; httpStatus: number; credits: number | null }> {
  const { HUNTER_API_KEY, HUNTER_API_URL } = env();
  if (!HUNTER_API_KEY) throw new ProviderError("auth", "Hunter is not configured");
  let response: Response;
  let body: unknown;
  try {
    const url = new URL(path, HUNTER_API_URL);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    // The key goes in a header, so it never appears in a logged address.
    response = await fetch(url, { headers: { "X-API-KEY": HUNTER_API_KEY }, signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]), redirect: "error" });
    body = await response.json().catch(() => null);
  } catch (cause) {
    if (signal.aborted) throw signal.reason;
    throw new ProviderError("transient", "Could not reach Hunter", { cause });
  }
  if (!response.ok || response.status === 222) {
    const kind = classify(response.status);
    throw new ProviderError(kind, `${MESSAGES[kind]} (HTTP ${response.status})`, { httpStatus: response.status, retryAfterMs: parseRetryAfter(response.headers.get("retry-after")) });
  }
  const used = Number(response.headers.get("x-credits-used"));
  return { body, httpStatus: response.status, credits: response.headers.has("x-credits-used") && Number.isFinite(used) && used >= 0 ? used : null };
}

const asCheck = (value: string | null | undefined): EmailCheck | null => (EMAIL_CHECKS as readonly string[]).includes(value ?? "") ? (value as EmailCheck) : null;
const asDate = (value: string | null | undefined) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
};

export const hunter = {
  id: "hunter",
  /** Hunter does not publish a fixed price per request. The header settles the real figure. */
  creditsPerRequest: 1,
  configurationProblem: () => (env().HUNTER_API_KEY ? null : "Set HUNTER_API_KEY on the web and worker services."),

  /** People Hunter has found or inferred at a domain. */
  async domainSearch(domain: string, signal: AbortSignal): Promise<{ people: HunterPerson[]; httpStatus: number; credits: number | null }> {
    // Ten is the most the free plan returns.
    const { body, httpStatus, credits } = await get("/v2/domain-search", { domain, limit: "10" }, signal);
    const parsed = domainSchema.safeParse(body);
    if (!parsed.success) throw new ProviderError("transient", "Hunter returned a response in an unexpected format", { httpStatus });
    const people = (parsed.data.data.emails ?? []).flatMap((raw) => {
      const e = emailSchema.safeParse(raw);
      if (!e.success) return [];
      const d = e.data;
      return [{
        email: d.value.toLowerCase(), personal: d.type !== "generic", inferred: d.provenance === "inferred", confidence: d.confidence ?? null,
        firstName: d.first_name?.trim() || null, lastName: d.last_name?.trim() || null, position: d.position?.trim() || null, linkedin: d.linkedin ?? null,
        phone: d.phone_number ?? null, check: asCheck(d.verification?.status), checkedAt: asDate(d.verification?.date), sourceUrl: d.sources?.find((s) => s.uri)?.uri ?? null,
      }];
    });
    return { people, httpStatus, credits };
  },

  /** Asks whether a mailbox exists. */
  async verify(email: string, signal: AbortSignal, wait: (ms: number) => Promise<void>): Promise<{ check: EmailCheck; score: number | null; httpStatus: number; credits: number | null }> {
    for (let poll = 1; ; poll++) {
      const { body, httpStatus, credits } = await get("/v2/email-verifier", { email }, signal);
      if (httpStatus === 202) {
        if (poll >= VERIFY_POLLS) throw new ProviderError("transient", "Hunter is still checking this address", { httpStatus, retryAfterMs: 60_000 });
        await wait(VERIFY_WAIT_MS);
        continue;
      }
      const parsed = verifySchema.safeParse(body);
      const check = asCheck(parsed.data?.data.status);
      if (!parsed.success || !check) throw new ProviderError("transient", "Hunter returned a response in an unexpected format", { httpStatus });
      return { check, score: parsed.data.data.score ?? null, httpStatus, credits };
    }
  },
};
