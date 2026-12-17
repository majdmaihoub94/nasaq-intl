import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parseRetryAfter, ProviderError } from "@/domain/providers/errors";
import { env, resetEnvForTests } from "@/server/env";
import { tavily } from "@/server/providers/discovery/tavily";
import { backoffMs } from "@/server/queue/definitions";
import { page, startTavilyStub } from "../support/tavily-stub";

let stub: Awaited<ReturnType<typeof startTavilyStub>>;
const base = { DATABASE_URL: "postgresql://x", REDIS_URL: "redis://x", TAVILY_API_KEY: "test-key" };

beforeAll(async () => {
  stub = await startTavilyStub(() => page([]));
  for (const [k, v] of Object.entries({ ...base, TAVILY_API_URL: stub.url })) vi.stubEnv(k, v);
  resetEnvForTests();
});
afterAll(async () => {
  await stub.stop();
  vi.unstubAllEnvs();
  resetEnvForTests();
});

const request = { query: "fit out Dubai UAE", language: "en" as const, depth: "basic" as const, maxResults: 50, excludedDomains: Array.from({ length: 200 }, (_, i) => `x${i}.ae`) };
const search = (signal = new AbortController().signal) => tavily.search(request, signal);

describe("Tavily adapter", () => {
  it("sends a request within the documented limits and keeps the key out of the body", async () => {
    stub.respondWith(() => page([{ title: "Example", url: "https://example.ae", content: "x".repeat(900), score: 0.9 }], 1));
    const result = await search();
    const sent = stub.requests[0]!;
    expect(sent.headers.authorization).toBe("Bearer test-key");
    expect(JSON.stringify(sent.body)).not.toContain("test-key");
    expect(sent.body).toMatchObject({ query: request.query, max_results: 20, search_depth: "basic", include_usage: true, include_raw_content: false });
    expect(sent.body.exclude_domains).toHaveLength(150);
    expect(result).toMatchObject({ actualCredits: 1, requestId: "stub-request", httpStatus: 200 });
    expect(result.items[0]!.snippet).toHaveLength(500);
  });
  it("skips malformed items and reports unknown cost as null", async () => {
    stub.respondWith(() => ({ body: { results: [{ title: "No address" }, null, { url: "https://ok.ae" }] } }));
    expect(await search()).toMatchObject({ actualCredits: null, items: [{ url: "https://ok.ae", title: "", snippet: "" }] });
  });
  it.each([[400, "invalid"], [401, "auth"], [403, "auth"], [429, "rate_limited"], [432, "quota"], [433, "quota"], [500, "transient"], [503, "transient"]])("reads HTTP %i as %s", async (status, kind) => {
    stub.respondWith(() => ({ status, headers: { "Retry-After": "7" }, body: { detail: { error: "secret detail" } } }));
    const error = await search().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toMatchObject({ kind, details: { httpStatus: status, retryAfterMs: 7000 } });
    expect((error as Error).message).not.toContain("secret");
    expect(stub.requests).toHaveLength(1);
  });
  it("treats an unreadable answer as temporary", async () => {
    stub.respondWith(() => ({ raw: "<html>" }));
    await expect(search()).rejects.toMatchObject({ kind: "transient" });
  });
  it("passes cancellation through as the caller's reason", async () => {
    stub.respondWith(() => "hang");
    const controller = new AbortController();
    const reason = new Error("stop");
    setTimeout(() => controller.abort(reason), 50);
    await expect(search(controller.signal)).rejects.toBe(reason);
  });
  it("says what is missing when there is no key", () => {
    vi.stubEnv("TAVILY_API_KEY", "");
    resetEnvForTests();
    expect(tavily.configurationProblem()).toMatch(/TAVILY_API_KEY/);
    vi.stubEnv("TAVILY_API_KEY", "test-key");
    resetEnvForTests();
    expect(tavily.configurationProblem()).toBeNull();
  });
  it("refuses any other host and never prints values", () => {
    vi.stubEnv("TAVILY_API_URL", "https://evil.example.com");
    resetEnvForTests();
    expect(() => env()).toThrow(/TAVILY_API_URL/);
    expect(() => env()).not.toThrow(/test-key/);
    vi.stubEnv("TAVILY_API_URL", stub.url);
    resetEnvForTests();
  });
});

describe("retries", () => {
  it("retries only what can succeed later", () => {
    expect((["auth", "quota", "invalid", "rate_limited", "transient"] as const).map((k) => new ProviderError(k, "").retryable)).toEqual([false, false, false, true, true]);
  });
  it("backs off and caps", () => {
    expect([1, 2, 3, 9].map((n) => backoffMs(n, 0))).toEqual([5_000, 20_000, 80_000, 600_000]);
    expect(backoffMs(1, 1)).toBe(3_750);
  });
  it("reads Retry-After as seconds or a date", () => {
    expect(parseRetryAfter("5")).toBe(5000);
    expect(parseRetryAfter("Thu, 01 Jan 2026 00:00:10 GMT", Date.parse("2026-01-01T00:00:00Z"))).toBe(10_000);
    expect(parseRetryAfter("99999")).toBe(600_000);
    expect(parseRetryAfter("soon")).toBeUndefined();
    expect(parseRetryAfter(null)).toBeUndefined();
  });
});
