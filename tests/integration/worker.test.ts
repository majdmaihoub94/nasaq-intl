import { spawn, type ChildProcess } from "node:child_process";
import { sql } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { withSystem, withUser } from "@/server/db/client";
import { createRedis, recordWorkerHeartbeat, takeRateSlot, workerState } from "@/server/queue/redis";
import { getCompany, listCompanies, companyFilters } from "@/server/services/companies";
import { estimateCampaign, setCampaignStatus } from "@/server/services/campaigns";
import { resumeProvider } from "@/server/services/admin";
import { csvImportInput, startCsvImport, startUrlImport } from "@/server/services/imports";
import { cancelRun, getRun, listResults, retryJob, reviewResults, startCampaignRun } from "@/server/services/runs";
import { campaignHandler } from "@/worker/handlers/campaign";
import { importHandler } from "@/worker/handlers/import";
import { recalculateHandler } from "@/worker/handlers/recalculate";
import { researchHandler } from "@/worker/handlers/research";
import { purgeExpiredText, startDueCampaigns, sweepJobs } from "@/worker/maintenance";
import { processJob } from "@/worker/runner";
import { freePort } from "../support/local-services";
import { page, startTavilyStub } from "../support/tavily-stub";
import { closeServices, ingest, makeCampaign, makeOrganisation, useServices, type Organisation } from "./helpers";

let org: Organisation;
let stub: Awaited<ReturnType<typeof startTavilyStub>>;
let redis: ReturnType<typeof createRedis>;
const never = new AbortController().signal;

beforeAll(async () => {
  stub = await startTavilyStub(() => page([]));
  useServices({ TAVILY_API_URL: stub.url });
  redis = createRedis("worker");
});
afterAll(async () => {
  redis.disconnect();
  await closeServices();
  await stub.stop();
});
beforeEach(async () => {
  org = await makeOrganisation();
});

const work = async (runId: string, shutdown = never) => {
  const { job } = (await getRun(org.admin, runId))!;
  await processJob(job!.id, { "discovery.campaign": campaignHandler(redis), "discovery.import": importHandler, "research.company": researchHandler(redis), "scoring.recalculate": recalculateHandler }, shutdown);
  return (await getRun(org.admin, runId))!;
};
const companies = async () => (await listCompanies(org.admin, companyFilters.parse({ q: "", sort: "oldest", page: 1 }))).rows;
const hit = (name: string, domain: string) => ({ title: `${name} | Architects in Dubai`, url: `https://www.${domain}/`, content: "Architecture firm and architects in Dubai, UAE", score: 0.9 });

describe("campaign runs", () => {
  it("finds companies, keeps provenance and does not repeat itself", async () => {
    stub.respondWith((_, i) => page(i === 0
      ? [hit("Northwind Studio", "northwindstudio.ae"), { title: "Top 10 architects in Dubai", url: "https://lists.example.org/" }, { title: "Architects trends in Dubai", url: "https://example.com/blog/post" }]
      : [hit("Northwind Studio", "northwindstudio.ae"), hit("Second", "second-studio.ae")]));
    const campaignId = await makeCampaign(org, { extraKeywords: ["architects"], assignedTo: org.sales.userId });
    const runId = await startCampaignRun(org.admin, campaignId, false);
    await expect(startCampaignRun(org.admin, campaignId, true)).rejects.toMatchObject({ code: "conflict" });
    const { run, job, credits, created, counts } = await work(runId);
    expect(run.status).toBe("completed");
    expect(job).toMatchObject({ status: "succeeded", progress_done: 2, progress_total: 2 });
    expect({ credits, created, counts }).toEqual({ credits: 2, created: 2, counts: { accepted: 2, rejected: 1, needs_review: 1 } });

    const rows = await companies();
    expect(rows.map((r) => [r.name, r.name_established, r.owner_id])).toEqual([["Northwind Studio", true, org.sales.userId], ["Second", true, org.sales.userId]]);
    const { evidence, sources, locations } = (await getCompany(org.admin, rows[0]!.id))!;
    expect(evidence.every((e) => e.source_url && e.origin === "tavily" && e.verification === "unverified" && e.confidence === "low")).toBe(true);
    expect(sources[0]).toMatchObject({ origin: "tavily", run_id: runId, export_allowed: false });
    expect(locations.map((l) => l.emirate)).toEqual(["dubai"]);

    // A second delivery of a finished job does nothing.
    const before = stub.requests.length;
    await work(runId);
    expect(stub.requests).toHaveLength(before);
    // The next run continues with new searches.
    const estimate = await estimateCampaign(org.admin, campaignId);
    const used = new Set(stub.requests.map((r) => r.body.query));
    expect(estimate.queries.some((q) => used.has(q.query))).toBe(false);
  });

  it("prefers a company's own page over an earlier list or article from the same site", async () => {
    stub.respondWith((_, i) => page([
      { title: "Top 10 architects in Dubai", url: "https://acorn-studio.ae/blog/top-10" }, { title: "Architects in Dubai", url: "https://birch-studio.ae/blog/post" }, hit("Cedar Studio", "cedar-studio.ae"),
    ].map((r, n) => (i === 0 ? r : [hit("Acorn Studio", "acorn-studio.ae"), hit("Birch Studio", "birch-studio.ae"), { title: "Top 10 architects", url: "https://cedar-studio.ae/blog" }][n]!))));
    const { counts, created } = await work(await startCampaignRun(org.admin, await makeCampaign(org, { extraKeywords: ["architects"] }), false));
    expect({ counts, created }).toEqual({ counts: { accepted: 3 }, created: 3 });
    expect((await companies()).map((c) => c.name).sort()).toEqual(["Acorn Studio", "Birch Studio", "Cedar Studio"]);
  });

  it("asks before repeating searches that just finished", async () => {
    stub.respondWith(() => page([]));
    const campaignId = await makeCampaign(org, { maxQueries: 100 });
    await work(await startCampaignRun(org.admin, campaignId, false));
    await expect(startCampaignRun(org.admin, campaignId, false)).rejects.toMatchObject({ code: "confirm" });
    await startCampaignRun(org.admin, campaignId, true);
  });

  it("lets a person decide on uncertain results", async () => {
    stub.respondWith(() => page([{ title: "Example One", url: "https://one-example.com/a/b", content: "architects UAE" }, { title: "Example Two", url: "https://two-example.com/a/b", content: "architects UAE" }]));
    const campaignId = await makeCampaign(org, { extraKeywords: ["architects"], maxQueries: 1, assignedTo: org.sales2.userId });
    const runId = await startCampaignRun(org.admin, campaignId, false);
    await work(runId);
    const [one, two] = await listResults(org.sales, runId, "needs_review", 1);
    expect(await companies()).toEqual([]);
    await reviewResults(org.sales, runId, [one!.id], "accept");
    await reviewResults(org.sales, runId, [two!.id], "reject");
    // A salesperson's decision cannot hand the company to a colleague.
    expect((await companies()).map((c) => [c.canonical_domain, c.owner_id])).toEqual([["one-example.com", null]]);
    expect(await reviewResults(org.sales, runId, [one!.id], "reject")).toEqual({ changed: 0 });

    const again = await startCampaignRun(org.admin, campaignId, true);
    await work(again);
    const rejected = await listResults(org.admin, again, "rejected", 1);
    expect(rejected.map((r) => [r.domain, r.reasons[0]])).toEqual([["two-example.com", "A colleague rejected this website before"]]);
  });

  it("stops at the company limit and at the budget", async () => {
    stub.respondWith((_, i) => page([hit(`Alpha${i}`, `alpha${i}.ae`), hit(`Beta${i}`, `beta${i}.ae`), hit(`Gamma${i}`, `gamma${i}.ae`)]));
    const capped = await work(await startCampaignRun(org.admin, await makeCampaign(org, { maxResults: 2, maxQueries: 3, extraKeywords: ["architects"] }), false));
    expect(capped.run).toMatchObject({ status: "completed", stop_reason: "max_results" });
    expect(await companies()).toHaveLength(2);

    stub.respondWith(() => page([]));
    const limited = await work(await startCampaignRun(org.admin, await makeCampaign(org, { name: "Budget", emirates: ["dubai", "sharjah"], maxQueries: 5, dailyCreditBudget: 2 }), true));
    expect(limited.run).toMatchObject({ status: "partial", stop_reason: "campaign_budget" });
    expect(limited.credits).toBe(2);
    expect(stub.requests).toHaveLength(2);
    expect(limited.queries.map((q) => q.status)).toEqual(["done", "done", "skipped", "skipped", "skipped"]);
  });

  it("suspends the provider on a bad key, without retrying", async () => {
    stub.respondWith(() => ({ status: 401 }));
    const runId = await startCampaignRun(org.admin, await makeCampaign(org), false);
    const failed = await work(runId);
    expect(stub.requests).toHaveLength(1);
    expect(failed.run.status).toBe("failed");
    expect(failed.job).toMatchObject({ status: "dead_letter", error_code: "auth" });
    expect(failed.credits).toBe(0);

    const blocked = await work(await startCampaignRun(org.admin, await makeCampaign(org, { name: "Other" }), true));
    expect(blocked.run).toMatchObject({ status: "failed", stop_reason: "provider_suspended" });
    expect(stub.requests).toHaveLength(1);

    await resumeProvider(org.admin, "tavily");
    stub.respondWith(() => page([]));
    await expect(retryJob(org.sales, failed.job!.id)).rejects.toMatchObject({ code: "forbidden" });
    await retryJob(org.admin, failed.job!.id);
    await expect(retryJob(org.admin, failed.job!.id)).rejects.toMatchObject({ code: "conflict" });
    expect((await work(runId)).run.status).toBe("completed");
  });

  it("retries temporary failures, continues where it stopped and gives up in the end", async () => {
    stub.respondWith((_, i) => (i === 1 ? { status: 503 } : page([hit(`Firm${i}`, `firm${i}.ae`)])));
    const runId = await startCampaignRun(org.admin, await makeCampaign(org, { extraKeywords: ["architects"] }), false);
    const first = await work(runId);
    expect(first.job).toMatchObject({ status: "retrying", attempts: 1, error_code: "transient" });
    expect(first.run.status).toBe("running");
    const second = await work(runId);
    expect(second.run.status).toBe("completed");
    // One for the first search, two for the second.
    expect(stub.requests).toHaveLength(3);
    expect(second.credits).toBe(2);

    stub.respondWith(() => ({ status: 503 }));
    const doomed = await startCampaignRun(org.admin, await makeCampaign(org, { name: "Doomed" }), true);
    for (let i = 0; i < 6; i++) await work(doomed);
    const end = (await getRun(org.admin, doomed))!;
    expect(end.job).toMatchObject({ status: "dead_letter", attempts: 4 });
    expect(stub.requests).toHaveLength(4);
    expect(end.run.status).toBe("failed");
  });

  it("skips a search the provider calls invalid and carries on", async () => {
    stub.respondWith((_, i) => (i === 0 ? { status: 400 } : page([])));
    const { run, queries } = await work(await startCampaignRun(org.admin, await makeCampaign(org), false));
    expect(run.status).toBe("partial");
    expect(queries.map((q) => q.status)).toEqual(["failed", "done"]);
  });

  it("cancels a search in progress", async () => {
    stub.respondWith(() => "hang");
    const runId = await startCampaignRun(org.sales, await makeCampaign(org, {}, org.sales), false);
    const working = work(runId);
    await expect.poll(() => stub.requests.length).toBe(1);
    await expect(cancelRun(org.sales2, runId)).rejects.toMatchObject({ code: "conflict" });
    await cancelRun(org.sales, runId);
    const { run, job, credits } = await working;
    expect(run.status).toBe("cancelled");
    expect(job!.status).toBe("cancelled");
    // It may have been charged, so the estimate stands.
    expect(credits).toBe(1);
  });

  it("hands a job back when the worker stops, without using an attempt", async () => {
    stub.respondWith(() => "hang");
    const runId = await startCampaignRun(org.admin, await makeCampaign(org), false);
    const shutdown = new AbortController();
    const working = work(runId, shutdown.signal);
    await expect.poll(() => stub.requests.length).toBe(1);
    shutdown.abort();
    expect((await working).job).toMatchObject({ status: "queued", attempts: 0, dispatched_at: null });
    stub.respondWith(() => page([]));
    expect((await work(runId)).run.status).toBe("completed");
  });

  it("keeps salespeople to their own campaigns", async () => {
    const campaignId = await makeCampaign(org);
    await expect(startCampaignRun(org.sales, campaignId, false)).rejects.toMatchObject({ code: "forbidden" });
    await expect(setCampaignStatus(org.sales, campaignId, "archived")).rejects.toMatchObject({ code: "forbidden" });
    await expect(makeCampaign(org, { assignedTo: org.sales2.userId }, org.sales)).rejects.toMatchObject({ code: "forbidden" });
    await expect(withUser(org.sales, (tx) => tx.insertInto("discovery_runs").values({ organisation_id: org.organisationId, campaign_id: campaignId, kind: "campaign", provider: "tavily", fingerprint: "x", config: "{}", requested_by: org.sales.userId }).execute())).rejects.toThrow(/row-level security/);
  });
});

describe("imports", () => {
  it("imports websites and reports the ones it cannot use", async () => {
    await ingest(org, { domain: "known.ae", name: "Known" });
    const runId = await startUrlImport(org.sales, { urls: "known.ae\nnew-one.ae, New One LLC\nfacebook.com/page", sourceNote: "Exhibition list", segmentId: org.segmentId });
    const { run, counts, created } = await work(runId);
    expect(run.status).toBe("partial");
    expect({ counts, created }).toEqual({ counts: { accepted: 2, error: 1 }, created: 1 });
    expect((await listResults(org.sales, runId, "error", 1))[0]).toMatchObject({ title: "facebook.com/page", reasons: ["Social or shared platform, not a company website"] });
  });
  it("imports a CSV once, however often it is sent", async () => {
    const csv = "Company Name,Website,Phone,Email,Emirate,Contact Person\nEmirates Example,example-a.ae,04 321 0000,sara.ali@example-a.ae,Dubai,Sara Ali\nمثال للتصميم,,04 321 0001,,الشارقة,\n,,,,Dubai,Nobody\n";
    const file = () => new File([csv], "list.csv", { type: "text/csv" });
    const input = csvImportInput.parse({ segmentId: null, sourceNote: "Licensed list", licenceNote: "One year", issuer: "", exportAllowed: true, lawfulUseConfirmed: true, mapping: { name: 0, website: 1, phone: 2, email: 3, emirate: 4 } });
    const runId = await startCsvImport(org.sales, file(), input);
    await expect(startCsvImport(org.sales, file(), input)).rejects.toMatchObject({ code: "conflict" });
    expect((await work(runId)).counts).toEqual({ accepted: 2, error: 1 });
    expect((await work(await startCsvImport(org.sales, file(), input))).created).toBe(0);
    const rows = await companies();
    expect(rows).toHaveLength(2);
    const { company, sources } = (await getCompany(org.admin, rows[0]!.id))!;
    expect(company).toMatchObject({ name: "Emirates Example", phone: "+97143210000", email: null });
    expect(sources[0]).toMatchObject({ licence_note: "One year", export_allowed: true });
    // The unmapped person and the personal address are nowhere in the database.
    const { rows: stored } = await withSystem((tx) => sql<{ n: number }>`select count(*)::int as n from discovery_results where fields::text ~* 'sara'`.execute(tx));
    expect(stored[0]!.n).toBe(0);
  });
  it("needs confirmation of lawful use", () => {
    expect(csvImportInput.safeParse({ segmentId: null, sourceNote: "List", licenceNote: "", issuer: "", exportAllowed: false, lawfulUseConfirmed: false, mapping: { name: 0 } }).success).toBe(false);
  });
  it("refuses damaged encodings", async () => {
    const input = csvImportInput.parse({ segmentId: null, sourceNote: "List", licenceNote: "", issuer: "", exportAllowed: false, lawfulUseConfirmed: true, mapping: { name: 0 } });
    await expect(startCsvImport(org.sales, new File([new Uint8Array([0x4e, 0x0a, 0xc7, 0xe1])], "x.csv"), input)).rejects.toThrow(/UTF-8/);
  });
});

describe("maintenance", () => {
  it("starts due campaigns once and moves the schedule on", async () => {
    stub.respondWith(() => page([]));
    const campaignId = await makeCampaign(org, { frequency: "daily" });
    const paused = await makeCampaign(org, { name: "Paused", frequency: "daily" });
    await setCampaignStatus(org.admin, paused, "paused");
    const tomorrow = new Date(Date.now() + 36 * 3600_000);
    await Promise.all([startDueCampaigns(tomorrow), startDueCampaigns(tomorrow), startDueCampaigns(tomorrow)]);
    const runs = await withSystem((tx) => tx.selectFrom("discovery_runs").selectAll().where("organisation_id", "=", org.organisationId).execute());
    expect(runs.map((r) => [r.campaign_id, r.trigger, r.requested_by])).toEqual([[campaignId, "scheduled", null]]);
    const { next_run_at } = await withSystem((tx) => tx.selectFrom("discovery_campaigns").select("next_run_at").where("id", "=", campaignId).executeTakeFirstOrThrow());
    expect(next_run_at!.getTime()).toBeGreaterThan(tomorrow.getTime());
  });
  it("clears old excerpts and keeps the rest", async () => {
    stub.respondWith(() => page([hit("Old", "old-excerpt.ae")]));
    const runId = await startCampaignRun(org.admin, await makeCampaign(org, { maxQueries: 1, extraKeywords: ["architects"] }), false);
    await work(runId);
    await purgeExpiredText();
    expect((await listResults(org.admin, runId, null, 1))[0]!.snippet).not.toBeNull();
    await withSystem((tx) => tx.updateTable("discovery_results").set({ retrieved_at: new Date(Date.now() - 200 * 86_400_000) }).where("run_id", "=", runId).execute());
    await purgeExpiredText();
    expect((await listResults(org.admin, runId, null, 1))[0]).toMatchObject({ snippet: null, domain: "old-excerpt.ae" });
    expect(await companies()).toHaveLength(1);
  });
  it("shares one request limit", async () => {
    const waits = await Promise.all(Array.from({ length: 5 }, () => takeRateSlot(redis, `test-${org.organisationId}`, 3)));
    expect(waits.filter((w) => w === 0).length).toBeGreaterThanOrEqual(3);
    expect(waits.filter((w) => w > 0).length).toBeGreaterThan(0);
  });
  it("reports whether a worker is running", async () => {
    expect(await workerState()).toBe("offline");
    await recordWorkerHeartbeat(redis);
    expect(await workerState()).toBe("online");
  });
});

describe("the worker process", () => {
  let child: ChildProcess | undefined;
  afterAll(() => void child?.kill("SIGKILL"));

  it("picks up a job saved while Redis was down, then stops cleanly", async () => {
    stub.respondWith(() => page([hit("Process", "process.ae")]));
    const campaignId = await makeCampaign(org, { maxQueries: 1, extraKeywords: ["architects"] });
    const good = process.env.REDIS_URL!;
    await closeServices();
    useServices({ TAVILY_API_URL: stub.url, REDIS_URL: `redis://127.0.0.1:${await freePort()}` });
    const runId = await startCampaignRun(org.admin, campaignId, false);
    expect((await getRun(org.admin, runId))!.job).toMatchObject({ status: "queued", dispatched_at: null });
    expect(await workerState()).toBe("unknown");
    await closeServices();
    useServices({ TAVILY_API_URL: stub.url, REDIS_URL: good });
    await withSystem((tx) => tx.updateTable("background_jobs").set({ created_at: new Date(Date.now() - 60_000) }).where("run_id", "=", runId).execute());

    const port = await freePort();
    child = spawn("node", ["dist/worker.mjs"], { env: { ...process.env, PORT: String(port) }, stdio: "pipe" });
    let output = "";
    child.stdout!.on("data", (d: Buffer) => (output += d.toString()));
    child.stderr!.on("data", (d: Buffer) => (output += d.toString()));
    await expect.poll(async () => (await getRun(org.admin, runId))!.run.status, { timeout: 20_000, message: "run completes" }).toBe("completed");
    expect((await fetch(`http://127.0.0.1:${port}/health`)).status).toBe(200);
    expect(await sweepJobs()).toBe(0);
    expect(output).not.toContain("test-key");
    const exit = new Promise<number | null>((resolve) => child!.once("exit", resolve));
    child.kill("SIGTERM");
    expect(await exit, output).toBe(0);
  }, 60_000);
});
