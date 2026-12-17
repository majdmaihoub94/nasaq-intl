import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withSystem } from "@/server/db/client";
import { providerSpend, reserveUsage, settleUsage } from "@/server/repositories/usage";
import { companyFilters, deleteCompany, dismissDuplicate, getCompany, listCompanies, listDuplicates, MERGED_TABLES, mergeCompanies } from "@/server/services/companies";
import { closeServices, ingest, makeCampaign, makeOrganisation, useServices, type Organisation } from "./helpers";

let org: Organisation;
beforeAll(() => useServices());
afterAll(closeServices);
const fresh = async () => (org = await makeOrganisation());
const total = async () => (await listCompanies(org.admin, companyFilters.parse({ q: "", sort: "newest", page: 1 }))).total;

describe("deduplication", () => {
  it("keeps one company when the same one arrives many times at once", async () => {
    await fresh();
    const results = await Promise.all(Array.from({ length: 12 }, (_, i) => ingest(org, { domain: "same.ae", name: i % 2 ? "Same Interiors LLC" : null })));
    expect(new Set(results.map((r) => r.companyId)).size).toBe(1);
    expect(results.filter((r) => r.isNew)).toHaveLength(1);
    expect(await total()).toBe(1);
    const { company, sources } = (await getCompany(org.admin, results[0]!.companyId))!;
    expect(company.name).toBe("Same Interiors LLC");
    expect(sources).toHaveLength(12);
  });
  it("fills gaps but never overwrites", async () => {
    await fresh();
    const { companyId } = await ingest(org, { domain: "gap.ae", name: "Gap", phone: "+97143210000" });
    await ingest(org, { domain: "gap.ae", name: "Other name", phone: "+97143219999", email: "info@gap.ae" });
    const { company, evidence } = (await getCompany(org.admin, companyId))!;
    expect(company).toMatchObject({ name: "Gap", phone: "+97143210000", email: "info@gap.ae" });
    // The disagreeing values are kept as evidence, not dropped.
    expect(evidence.filter((e) => e.field === "phone").map((e) => e.value).sort()).toEqual(["+97143210000", "+97143219999"]);
  });
  it("takes a website learned through a licensed record", async () => {
    await fresh();
    const licensedId = { issuer: "register", value: "77" };
    const { companyId } = await ingest(org, { name: "Licensed", licensedId });
    expect(await ingest(org, { name: "Licensed", licensedId, domain: "licensed.ae" })).toMatchObject({ companyId, isNew: false });
    expect((await getCompany(org.admin, companyId))!.company.canonical_domain).toBe("licensed.ae");
  });
  it("queues uncertain matches instead of merging them", async () => {
    await fresh();
    await ingest(org, { domain: "acme-interiors.ae", name: "Acme Interiors LLC" });
    expect(await ingest(org, { domain: "acmeinteriors.com", name: "Acme Interiors" })).toMatchObject({ isNew: true, possibleDuplicates: 1 });
    expect(await total()).toBe(2);
    const [pair] = await listDuplicates(org.manager);
    expect(pair!.reasons).toEqual(["Same name", "Different websites"]);
    await dismissDuplicate(org.manager, pair!.id);
    await ingest(org, { domain: "acmeinteriors.com", name: "Acme Interiors" });
    expect(await listDuplicates(org.manager)).toEqual([]);
  });
  it("finds Arabic names written differently", async () => {
    await fresh();
    await ingest(org, { domain: "one.ae", name: "مؤسسة الأمثال للتصميم" });
    expect((await ingest(org, { domain: "two.ae", name: "الامثال للتصميم ذ.م.م" })).possibleDuplicates).toBe(1);
    expect((await ingest(org, { domain: "three.ae", name: "الأمثال للتصميمات" })).possibleDuplicates).toBeGreaterThan(0);
  });
  it("does not match across organisations", async () => {
    await fresh();
    const other = await makeOrganisation();
    const first = await ingest(org, { domain: "shared.ae" });
    const second = await ingest(other, { domain: "shared.ae" });
    expect(second.isNew).toBe(true);
    expect(second.companyId).not.toBe(first.companyId);
  });
});

describe("merging", () => {
  it("moves everything, keeps existing values and redirects open questions", async () => {
    await fresh();
    const keep = await ingest(org, { domain: "keep.ae", name: "Merge Me", locations: [{ emirate: "dubai" }] }, "https://source.example/shared");
    const drop = await ingest(org, { domain: "drop.ae", name: "Merge Me LLC", phone: "+97143210000", locations: [{ emirate: "dubai" }, { emirate: "sharjah" }] }, "https://source.example/shared");
    const third = await ingest(org, { domain: "third.ae", name: "Merge Me Co" });
    const pairs = await listDuplicates(org.manager);
    expect(pairs).toHaveLength(3);
    const pair = pairs.find((p) => [p.a_id, p.b_id].sort().join() === [keep.companyId, drop.companyId].sort().join())!;
    await mergeCompanies(org.manager, pair.id, keep.companyId);

    const { company, locations, evidence, sources } = (await getCompany(org.admin, keep.companyId))!;
    expect(company).toMatchObject({ name: "Merge Me", canonical_domain: "keep.ae", phone: "+97143210000" });
    expect(locations.map((l) => l.emirate).sort()).toEqual(["dubai", "sharjah"]);
    expect(evidence.filter((e) => e.field === "website")).toHaveLength(2);
    expect(sources).toHaveLength(1);
    expect(await total()).toBe(2);
    expect((await getCompany(org.admin, drop.companyId))!.company.merged_into_id).toBe(keep.companyId);
    // The dropped domain now leads to the kept company.
    expect(await ingest(org, { domain: "drop.ae" })).toMatchObject({ companyId: keep.companyId, isNew: false });
    const left = await listDuplicates(org.manager);
    expect(left).toHaveLength(1);
    expect([left[0]!.a_id, left[0]!.b_id].sort()).toEqual([keep.companyId, third.companyId].sort());
    await expect(mergeCompanies(org.manager, pair.id, keep.companyId)).rejects.toMatchObject({ code: "conflict" });
    await expect(mergeCompanies(org.sales, left[0]!.id, keep.companyId)).rejects.toMatchObject({ code: "forbidden" });
    await deleteCompany(org.admin, keep.companyId);
    expect(await total()).toBe(1);
  });
  it("accounts for every table that points at a company", async () => {
    // Read-only until a later phase writes to them. Move a table to MERGED_TABLES when it starts being used.
    const unused = ["company_intelligence", "company_scores", "contacts", "project_companies", "opportunities", "outreach_drafts", "outreach_history", "tasks", "meetings"];
    const { rows } = await withSystem((tx) => sql<{ t: string }>`select table_name as t from information_schema.columns where table_schema = 'public' and column_name = 'company_id'`.execute(tx));
    expect(rows.map((r) => r.t).sort()).toEqual([...MERGED_TABLES, ...unused].sort());
    const writable = await withSystem((tx) => sql<{ t: string }>`select t from unnest(${unused}::text[]) t where has_table_privilege('nasaq_app', 'public.' || t, 'insert')`.execute(tx));
    expect(writable.rows).toEqual([]);
  });
});

describe("company list", () => {
  it("searches and filters without treating input as a pattern", async () => {
    await fresh();
    await ingest(org, { domain: "alpha.ae", name: "Alpha Design LLC", segmentId: org.segmentId, locations: [{ emirate: "dubai" }] });
    await ingest(org, { domain: "beta.ae", name: "Beta Build", ownerId: org.sales.userId });
    const find = async (f: object, actor = org.sales) => (await listCompanies(actor, companyFilters.parse({ q: "", sort: "name", page: 1, ...f }))).rows.map((r) => r.name);
    expect(await find({ q: "alpha" })).toEqual(["Alpha Design LLC"]);
    expect(await find({ q: "beta.ae" })).toEqual(["Beta Build"]);
    expect(await find({ q: "%" })).toEqual([]);
    expect(await find({ q: "' or 1=1 --" })).toEqual([]);
    expect(await find({ emirate: "dubai" })).toEqual(["Alpha Design LLC"]);
    expect(await find({ emirate: "none" })).toEqual(["Beta Build"]);
    expect(await find({ segment: "none" })).toEqual(["Beta Build"]);
    expect(await find({ owner: "me" })).toEqual(["Beta Build"]);
    expect(await find({ owner: "none" })).toEqual(["Alpha Design LLC"]);
    expect(await find({ segment: "nonsense" })).toHaveLength(2);
    expect(await find({ page: 2 })).toEqual([]);
  });
});

describe("budgets", () => {
  it("never overspend when many requests arrive at once", async () => {
    await fresh();
    const campaignId = await makeCampaign(org, { dailyCreditBudget: 1000 });
    const { runId, jobId } = await withSystem(async (tx) => {
      const run = await tx.insertInto("discovery_runs").values({ organisation_id: org.organisationId, campaign_id: campaignId, kind: "campaign", provider: "tavily", fingerprint: "f", config: "{}" }).returning("id").executeTakeFirstOrThrow();
      const job = await tx.insertInto("background_jobs").values({ organisation_id: org.organisationId, type: "discovery.campaign", run_id: run.id, idempotency_key: run.id, payload: "{}" }).returning("id").executeTakeFirstOrThrow();
      await tx.updateTable("provider_configurations").set({ daily_credit_budget: 7, monthly_credit_budget: 9 }).where("organisation_id", "=", org.organisationId).execute();
      return { runId: run.id, jobId: job.id };
    });
    const reserve = (credits = 2, now?: Date) => withSystem((tx) => reserveUsage(tx, { organisationId: org.organisationId, provider: "tavily", operation: "search:advanced", credits, campaignId, runId, jobId }, now));
    const outcomes = await Promise.all(Array.from({ length: 10 }, () => reserve()));
    expect(outcomes.filter((o) => o.ok)).toHaveLength(3);
    expect(outcomes.filter((o) => !o.ok).every((o) => !o.ok && o.reason === "daily_budget")).toBe(true);
    expect((await withSystem((tx) => providerSpend(tx, org.organisationId, "tavily"))).today).toBe(6);

    // A refused request gives its credits back. A reported cost replaces the estimate.
    const [first, second] = outcomes.filter((o): o is { ok: true; usageId: string } => o.ok);
    await withSystem((tx) => settleUsage(tx, org.organisationId, first!.usageId, { status: "released", durationMs: 1 }));
    await withSystem((tx) => settleUsage(tx, org.organisationId, second!.usageId, { status: "settled", actualCredits: 1, durationMs: 1 }));
    expect((await withSystem((tx) => providerSpend(tx, org.organisationId, "tavily"))).today).toBe(3);
  });
});
