import path from "node:path";
import { sql } from "kysely";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { withSystem, withUser } from "@/server/db/client";
import { changeMember, saveProvider } from "@/server/services/admin";
import { assignCompanies, claimCompany, deleteCompany, getCompany, listCompanies, companyFilters, setCompanyStage, updateCompany, companyInput } from "@/server/services/companies";
import { saveSegment, segmentInput } from "@/server/services/segments";
import { migrate } from "../../scripts/migrate";
import { closeServices, ingest, makeCampaign, makeOrganisation, useServices, type Organisation } from "./helpers";

let a: Organisation;
let b: Organisation;
beforeAll(async () => {
  useServices();
  a = await makeOrganisation();
  b = await makeOrganisation();
});
afterAll(closeServices);

const everyone = companyFilters.parse({ q: "", sort: "newest", page: 1 });

describe("migrations", () => {
  it("do nothing when run again", async () => {
    const lines: string[] = [];
    await migrate({ connectionString: inject("databaseUrl") }, path.resolve("supabase/migrations"), (l: string) => lines.push(l));
    const client = new pg.Client({ connectionString: inject("databaseUrl") });
    await client.connect();
    expect((await client.query("select count(*)::int n from supabase_migrations.schema_migrations")).rows[0].n).toBe(10);
    await client.end();
  });
});

describe("database access", () => {
  it("turns on Row Level Security for every table, with a policy", async () => {
    const { rows } = await withSystem((tx) => sql<{ relname: string }>`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and (not c.relrowsecurity or not exists (select 1 from pg_policy p where p.polrelid = c.oid))`.execute(tx));
    expect(rows).toEqual([]);
  });
  it("gives Supabase's browser roles nothing", async () => {
    const { rows } = await withSystem((tx) => sql<{ t: string }>`select r.rolname || ':' || c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace, pg_roles r
      where n.nspname = 'public' and c.relkind in ('r', 'v') and r.rolname in ('anon', 'authenticated')
        and has_table_privilege(r.rolname, c.oid, 'select, insert, update, delete, truncate')`.execute(tx));
    expect(rows).toEqual([]);
    const functions = await withSystem((tx) => sql<{ f: string }>`select p.proname as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private') and p.prosecdef and has_function_privilege('anon', p.oid, 'execute')`.execute(tx));
    expect(functions.rows).toEqual([]);
  });
  it("shows one organisation nothing of another, in any table", async () => {
    const { companyId } = await ingest(a, { domain: "isolated.ae", name: "Isolated" });
    await makeCampaign(a);
    const { rows: tables } = await withSystem((tx) => sql<{ t: string }>`select table_name as t from information_schema.columns where table_schema = 'public' and column_name = 'organisation_id'`.execute(tx));
    expect(tables.length).toBeGreaterThan(30);
    for (const { t } of tables) {
      const leaked = await withUser(b.admin, (tx) => sql<{ n: number }>`select count(*)::int as n from ${sql.table(t)} where organisation_id = ${a.organisationId}`.execute(tx));
      expect(leaked.rows[0]!.n, t).toBe(0);
    }
    expect(await getCompany(b.admin, companyId)).toBeNull();
    // Claiming another organisation's context does not help without a membership.
    expect((await listCompanies({ ...b.admin, organisationId: a.organisationId }, everyone)).total).toBe(0);
  });
  it("refuses writes into another organisation and references across organisations", async () => {
    await expect(withUser(b.admin, (tx) => tx.insertInto("companies").values({ organisation_id: a.organisationId, name: "X", name_normalised: "x" }).execute())).rejects.toThrow(/row-level security/);
    await expect(withSystem((tx) => tx.insertInto("companies").values({ organisation_id: b.organisationId, name: "X", name_normalised: "x", segment_id: a.segmentId }).execute())).rejects.toThrow(/foreign key/);
  });
  it("removes access the moment a member is deactivated", async () => {
    const org = await makeOrganisation();
    const { companyId } = await ingest(org, { name: "Theirs", domain: "theirs.ae", ownerId: org.sales.userId });
    expect((await listCompanies(org.sales, everyone)).total).toBe(1);
    const memberId = await withSystem(async (tx) => (await tx.selectFrom("organisation_members").select("id").where("user_id", "=", org.sales.userId).executeTakeFirstOrThrow()).id);
    await changeMember(org.admin, memberId, { status: "deactivated" });
    expect((await listCompanies(org.sales, everyone)).total).toBe(0);
    expect((await getCompany(org.admin, companyId))!.company.owner_id).toBeNull();
  });
  it("does not let anyone edit or delete the audit log, nor write in someone else's name", async () => {
    await expect(withUser(a.admin, (tx) => tx.updateTable("audit_logs").set({ action: "x" }).execute())).rejects.toThrow(/permission denied/);
    await expect(withUser(a.admin, (tx) => tx.deleteFrom("audit_logs").execute())).rejects.toThrow(/permission denied/);
    await expect(withUser(a.sales, (tx) => tx.insertInto("audit_logs").values({ organisation_id: a.organisationId, actor_id: a.admin.userId, action: "x", entity_type: "x" }).execute())).rejects.toThrow(/row-level security/);
    expect(await withUser(a.sales, (tx) => tx.selectFrom("audit_logs").selectAll().execute())).toEqual([]);
  });
  it("leaves no user context on a pooled connection", async () => {
    await Promise.all(Array.from({ length: 20 }, () => listCompanies(a.admin, everyone)));
    const { rows } = await withSystem((tx) => sql<{ role: string; user: string | null }>`select current_user::text as role, nullif(current_setting('app.user_id', true), '') as user`.execute(tx));
    expect(rows[0]).toEqual({ role: "nasaq_owner", user: null });
  });
});

describe("roles", () => {
  const provider = { enabled: true, dailyCreditBudget: 10, monthlyCreditBudget: 100, unitCostUsd: 0.008, requestsPerMinute: 60 };
  it("keeps administration to admins, in the services and in the database", async () => {
    await expect(saveProvider(a.manager, "tavily", provider)).rejects.toMatchObject({ code: "forbidden" });
    expect((await withUser(a.manager, (tx) => tx.updateTable("provider_configurations").set({ daily_credit_budget: 999 }).executeTakeFirst())).numUpdatedRows).toBe(0n);
    expect((await withUser(a.manager, (tx) => tx.updateTable("organisation_members").set({ role: "admin" }).where("user_id", "=", a.manager.userId).executeTakeFirst())).numUpdatedRows).toBe(0n);
    const { companyId } = await ingest(a, { domain: "keepme.ae" });
    await expect(deleteCompany(a.manager, companyId)).rejects.toMatchObject({ code: "forbidden" });
    await expect(deleteCompany({ ...a.manager, role: "admin" }, companyId)).rejects.toMatchObject({ code: "not_found" });
    await deleteCompany(a.admin, companyId);
    expect(await getCompany(a.admin, companyId)).toBeNull();
  });
  it("keeps segments to managers", async () => {
    const input = segmentInput.parse({ name: "New", description: "", relevantServices: [], targetJobTitles: [], qualificationCriteria: [], partnershipOpportunities: "", outreachApproach: "", emirates: [], priorityWeight: 5, isActive: true, keywordsEn: ["b two", "a one", "B two"], keywordsAr: [], excludedEn: [], excludedAr: [] });
    await expect(saveSegment(a.sales, null, input)).rejects.toMatchObject({ code: "forbidden" });
    const id = await saveSegment(a.manager, null, input);
    const { getSegment } = await import("@/server/services/segments");
    expect((await getSegment(a.sales, id))!.keywordsEn).toHaveLength(2);
    await expect(saveSegment(a.manager, null, input)).rejects.toMatchObject({ code: "conflict" });
  });
  it("lets salespeople work unowned companies and their own only", async () => {
    const { companyId } = await ingest(a, { domain: "claim.ae", name: "Claim" });
    const outcomes = await Promise.allSettled([claimCompany(a.sales, companyId), claimCompany(a.sales2, companyId)]);
    expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    const winner = outcomes[0]!.status === "fulfilled" ? a.sales : a.sales2;
    const loser = winner === a.sales ? a.sales2 : a.sales;
    await expect(setCompanyStage(loser, companyId, { stage: "discovered", reason: null })).rejects.toMatchObject({ code: "forbidden" });
    await setCompanyStage(winner, companyId, { stage: "disqualified", reason: "Closed" });
    expect((await withUser(loser, (tx) => tx.updateTable("companies").set({ owner_id: loser.userId }).where("id", "=", companyId).executeTakeFirst())).numUpdatedRows).toBe(0n);
    await expect(withUser(winner, (tx) => tx.updateTable("companies").set({ owner_id: loser.userId }).where("id", "=", companyId).execute())).rejects.toThrow(/row-level security/);
    await expect(assignCompanies(winner, [companyId], loser.userId)).rejects.toMatchObject({ code: "forbidden" });
    expect(await assignCompanies(a.manager, [companyId], loser.userId)).toBe(1);
    expect(await assignCompanies(a.manager, [companyId], loser.userId)).toBe(0);
  });
  it("records what a person enters as verified by them", async () => {
    const { companyId } = await ingest(a, { domain: "edit.ae" });
    await updateCompany(a.sales, companyId, companyInput.parse({ name: "Edit Interiors", website: "https://edit.ae", phone: "04 321 0000", email: "", description: "", segmentId: null, emirate: "dubai" }));
    const { company, evidence } = (await getCompany(a.sales, companyId))!;
    expect(company).toMatchObject({ name_established: true, phone: "+97143210000", canonical_domain: "edit.ae" });
    expect(evidence.filter((e) => e.verification === "verified").map((e) => e.field).sort()).toEqual(expect.arrayContaining(["emirate", "name", "phone"]));
    expect(evidence.find((e) => e.field === "name")).toMatchObject({ verified_by: a.sales.userId, origin: "manual" });
    await ingest(a, { domain: "taken.ae" });
    await expect(updateCompany(a.sales, companyId, companyInput.parse({ name: "Edit Interiors", website: "https://taken.ae", phone: "", email: "", description: "", segmentId: null, emirate: null }))).rejects.toMatchObject({ code: "conflict" });
  });
  it("always keeps one active admin, even when two are removed at once", async () => {
    const org = await makeOrganisation();
    const ids = await withSystem((tx) => tx.selectFrom("organisation_members").select(["id", "user_id"]).where("organisation_id", "=", org.organisationId).execute());
    const id = (userId: string) => ids.find((m) => m.user_id === userId)!.id;
    await expect(changeMember(org.admin, id(org.admin.userId), { role: "manager" })).rejects.toMatchObject({ code: "conflict" });
    await changeMember(org.admin, id(org.manager.userId), { role: "admin" });
    const second = { ...org.manager, role: "admin" as const };
    const results = await Promise.allSettled([changeMember(org.admin, id(second.userId), { status: "deactivated" }), changeMember(second, id(org.admin.userId), { status: "deactivated" })]);
    const admins = await withSystem((tx) => tx.selectFrom("organisation_members").select("id").where("organisation_id", "=", org.organisationId).where("role", "=", "admin").where("status", "=", "active").execute());
    expect(admins.length, JSON.stringify(results)).toBeGreaterThanOrEqual(1);
  });
});
