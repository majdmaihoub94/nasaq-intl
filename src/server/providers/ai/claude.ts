import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { parseRetryAfter, ProviderError, type ProviderErrorKind } from "@/domain/providers/errors";
import { env } from "@/server/env";

export const CLAUDE_MODEL = "claude-opus-5-5";
/** US dollars per million tokens. https://platform.claude.com/docs/en/about-claude/pricing */
const PRICES: Record<string, { input: number; output: number }> = { [CLAUDE_MODEL]: { input: 4, output: 20 } };
/** Anthropic may hand a declined request to another Opus model. This is the dearest of them. */
const OTHER_PRICE = { input: 5, output: 25 };
const MAX_OUTPUT_TOKENS = 16_000;
const TIMEOUT_MS = 5 * 60_000;

const cents = (model: string, input: number, output: number) => {
  const price = PRICES[model] ?? OTHER_PRICE;
  return (input * price.input + output * price.output) / 10_000;
};
const roundUp = (value: number) => Math.ceil(value * 100) / 100;

/** The most a request can cost. Arabic uses about one token for every two characters. */
export const estimateCents = (characters: number) => roundUp(cents(CLAUDE_MODEL, characters / 2 + 3_000, MAX_OUTPUT_TOKENS));

export interface AiUsage { model: string; inputTokens: number; outputTokens: number; cents: number; requestId: string | null }
/** Set when an unusable answer was still charged for. */
export class ChargedProviderError extends ProviderError {
  constructor(kind: ProviderErrorKind, message: string, readonly usage: AiUsage) {
    super(kind, message, { httpStatus: 200 });
  }
}

export interface AiRequest<T> {
  /** Trusted instructions. Never put website text here. */
  system: string;
  task: string;
  /** Trusted instructions that follow the data. */
  question: string;
  /** Untrusted text, sent as a JSON tool result so that it cannot pass for an instruction. */
  source: { tool: string; description: string; data: unknown };
  schema: z.ZodType<T>;
}

function readUsage(message: Anthropic.Beta.BetaMessage, requestId: string | null): AiUsage {
  const total = (u: { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null }) =>
    ({ input: u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0), output: u.output_tokens });
  const parts = (message.usage.iterations ?? []).flatMap((i) => {
    if (i.type === "fallback_message") return [{ model: i.model as string, ...total(i) }];
    return i.type === "message" ? [{ model: CLAUDE_MODEL as string, ...total(i) }] : [];
  });
  const all = parts.length ? parts : [{ model: message.model as string, ...total(message.usage) }];
  return {
    model: message.model, requestId, inputTokens: all.reduce((a, p) => a + p.input, 0), outputTokens: all.reduce((a, p) => a + p.output, 0),
    cents: roundUp(all.reduce((a, p) => a + cents(p.model, p.input, p.output), 0)),
  };
}

function asProviderError(error: unknown): ProviderError {
  if (error instanceof Anthropic.APIConnectionError) return new ProviderError("transient", "Could not reach Claude", { cause: error });
  if (!(error instanceof Anthropic.APIError) || error.status === undefined) return new ProviderError("transient", "Claude returned a response in an unexpected format", { cause: error });
  const status = error.status as number;
  const make = (kind: ProviderErrorKind, message: string) => new ProviderError(kind, `${message} (HTTP ${status})`, { httpStatus: status, retryAfterMs: parseRetryAfter(error.headers?.get("retry-after") ?? null) });
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) return make("auth", "Claude rejected the API key");
  if (status === 402 || error.type === "billing_error") return make("quota", "The Anthropic account has no credit left");
  // The API answers a missing model and one this account may not use alike. Only a person can fix either.
  if (error instanceof Anthropic.NotFoundError) return make("auth", `This Anthropic account cannot use ${CLAUDE_MODEL}`);
  if (error instanceof Anthropic.RateLimitError) return make("rate_limited", "Claude is limiting requests");
  if (status >= 500 || status === 408 || status === 409) return make("transient", "Claude is temporarily unavailable");
  return make("invalid", "Claude rejected the request");
}

export const claude = {
  id: "anthropic",
  configurationProblem: () => (env().ANTHROPIC_API_KEY ? null : "Set ANTHROPIC_API_KEY on the web and worker services."),

  /** One question, one answer in a fixed shape. Claude is given no tool it can use, so text it reads cannot make it act. */
  async ask<T>(request: AiRequest<T>, signal: AbortSignal): Promise<{ output: T; usage: AiUsage }> {
    const { ANTHROPIC_API_KEY, ANTHROPIC_API_URL } = env();
    if (!ANTHROPIC_API_KEY) throw new ProviderError("auth", "Claude is not configured");
    // The job runner decides about retries, because each attempt reserves its own budget.
    const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY, authToken: null, baseURL: ANTHROPIC_API_URL, maxRetries: 0, timeout: TIMEOUT_MS, logLevel: "off" });
    let message: Anthropic.Beta.BetaMessage;
    let requestId: string | null;
    try {
      const { data, request_id } = await client.beta.messages.create({
        model: CLAUDE_MODEL,
        max_tokens: MAX_OUTPUT_TOKENS,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "medium", format: betaZodOutputFormat(request.schema) },
        system: request.system,
        tools: [{ name: request.source.tool, description: request.source.description, input_schema: { type: "object", properties: {}, additionalProperties: false } }],
        tool_choice: { type: "none" },
        messages: [
          { role: "user", content: request.task },
          { role: "assistant", content: [{ type: "tool_use", id: "toolu_research_source", name: request.source.tool, input: {} }] },
          { role: "user", content: [
            { type: "tool_result", tool_use_id: "toolu_research_source", content: JSON.stringify(request.source.data) },
            { type: "text", text: request.question },
          ] },
        ],
      }, { signal }).withResponse();
      message = data;
      requestId = request_id ?? null;
    } catch (error) {
      if (signal.aborted) throw signal.reason;
      throw asProviderError(error);
    }
    const usage = readUsage(message, requestId);
    if (message.stop_reason === "refusal") throw new ChargedProviderError("invalid", "Claude declined to analyse this website", usage);
    if (message.stop_reason === "max_tokens") throw new ChargedProviderError("invalid", "Claude's answer was too long to use", usage);
    const text = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new ChargedProviderError("invalid", "Claude's answer could not be read", usage);
    }
    const parsed = request.schema.safeParse(json);
    if (!parsed.success) throw new ChargedProviderError("invalid", "Claude's answer had an unexpected shape", usage);
    return { output: parsed.data, usage };
  },
};
