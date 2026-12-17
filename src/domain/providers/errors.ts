/**
 * auth, quota: stop and suspend the provider, a person has to act.
 * invalid: this request can never succeed, so skip it.
 * rate_limited, transient: try again later.
 */
export type ProviderErrorKind = "auth" | "quota" | "invalid" | "rate_limited" | "transient";

export class ProviderError extends Error {
  override readonly name = "ProviderError";
  constructor(
    readonly kind: ProviderErrorKind,
    message: string,
    readonly details: { httpStatus?: number; retryAfterMs?: number; requestId?: string; cause?: unknown } = {},
  ) {
    super(message, { cause: details.cause });
  }
  get retryable() {
    return this.kind === "rate_limited" || this.kind === "transient";
  }
}

/** Seconds or an HTTP date, capped at ten minutes. */
export function parseRetryAfter(value: string | null, now = Date.now()): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - now;
  return Number.isFinite(ms) && ms >= 0 ? Math.min(ms, 600_000) : undefined;
}
