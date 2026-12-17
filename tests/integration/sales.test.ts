import { sql } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { withSystem, withUser } from "@/server/db/client";
import { createRedis } from "@/server/queue/redis";
import { getCompany, listDuplicates, mergeCompanies, setCompanyStage, stageInput } from "@/server/services/companies";
import { addContact, checkContactEmail, contactInput, deleteContact, erasePeople, findPersonalData, saveContactSettings, startContactSearch, type ContactInput } from "@/server/services/contacts";
import { addEvidence, evidenceInput } from "@/server/services/evidence";
import { approveDraft, createDraft, draftInput, editDraft, getSalesView, listMyDrafts, outreachInput, recordOutreach } from "@/server/services/outreach";
import { listPipeline, pipelineFilters } from "@/server/services/pipeline";
import { addSuppression, removeSuppression, suppressionInput } from "@/server/services/suppression";
import { createTask, listMyTasks, setTaskStatus, taskInput } from "@/server/services/tasks";
import { jobHandlers } from "@/worker/handlers";
import { processJob } from "@/worker/runner";
import { contactStub, draftReply, type ContactWorld } from "../support/contacts-stub";
import { startTavilyStub as startStub } from "../support/tavily-stub";
import { closeServices, ingest, makeOrganisation, useServices, type Organisation } from "./helpers";

let org: Organisation;
let stub: Awaited<ReturnType<typeof startStub>>;
let redis: ReturnType<typeof createRedis>;

beforeAll(async () => {
  stub = await startStub(() => ({}));
  useServices({ APOLLO_API_KEY: "ap", APOLLO_API_URL: stub.url, HUNTER_API_KEY: "hu", HUNTER_API_URL: stub.url, ANTHROPIC_API_KEY: "ak", ANTHROPIC_API_URL: stub.url });
  redis = createRedis("worker");
});
afterAll(async () => {
  redis.disconnect();
  await closeServices();
  await stub.stop();
});
beforeEach(async () => {
  org = await makeOrganisation();
  await redis.flushdb();
});

/** 10:00 and 20:00 in Dubai. */
const MORNING = new Date("2026-12-15T06:00:00Z");
const EVENING = new Date("2026-12-15T16:00:00Z");

const person = (over: Partial<Record<keyof ContactInput, unknown>> = {}) => contactInput.parse({
  fullName: "Layla Haddad", jobTitle: "Managing Director", email: "layla@acorn.ae", phone: "+971 50 123 4567", linkedinUrl: "", roleConfirmed: true,
  lawfulBasis: "legitimate_interest", lawfulBasisNote: "Designs villas where our systems are specified", notes: "", ...over,
});
const draft = (over: Partial<Record<string, unknown>> = {}) => draftInput.parse({ contactId: null, channel: "email", language: "en", purpose: "Introduce lighting control", subject: "Lighting control", body: "Hello Layla", write: false, ...over });
const outcome = (over: Partial<Record<string, unknown>>) => outreachInput.parse({ contactId: null, channel: "email", outcome: "sent", draftId: null, notes: "", ...over });
const make = async (domain = "acorn.ae", name = "Acorn Studio") => (await ingest(org, { domain, name })).companyId;
const stage = async (id: string) => (await getCompany(org.admin, id))!.company.stage;
const contactRow = (id: string) => withSystem((tx) => tx.selectFrom("contacts").selectAll().where("id", "=", id).executeTakeFirstOrThrow());
const runJob = async (column: "contact_search_id" | "contact_id" | "outreach_draft_id", value: string) => {
  const job = await withSystem((tx) => tx.selectFrom("background_jobs").select("id").where(column, "=", value).orderBy("created_at", "desc").executeTakeFirstOrThrow());
  await processJob(job.id, jobHandlers(redis), new AbortController().signal);
};

describe("working a company", () => {
  it("lets only one salesperson work a company, and says who", async () => {
    const id = await make();
    await addContact(org.sales, id, person());
    expect((await getCompany(org.admin, id))!.company.owner_id).toBe(org.sales.userId);
    expect(await stage(id)).toBe("contact_identified");
    await expect(addContact(org.sales2, id, person({ email: "omar@acorn.ae", fullName: "Omar" }))).rejects.toMatchObject({ code: "forbidden", message: expect.stringContaining(org.sales.email) });
    await expect(createDraft(org.sales2, id, draft())).rejects.toMatchObject({ code: "forbidden" });
    await expect(createTask(org.sales2, id, taskInput.parse({ title: "Call", dueOn: "", assignedTo: null, contactId: null, notes: "" }))).rejects.toMatchObject({ code: "forbidden" });
    // A manager may still act, without taking the company.
    await addContact(org.manager, id, person({ email: "omar@acorn.ae", fullName: "Omar Saleh" }));
    expect((await getCompany(org.admin, id))!.company.owner_id).toBe(org.sales.userId);
  });

  it("gives an unowned company to exactly one of two people acting at once", async () => {
    const id = await make();
    const results = await Promise.allSettled([addContact(org.sales, id, person()), addContact(org.sales2, id, person({ email: "omar@acorn.ae", fullName: "Omar" }))]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({ reason: { code: expect.stringMatching(/forbidden|conflict/) } });
  });

  it("refuses a colleague's company in the database too", async () => {
    const id = await make();
    await addContact(org.sales, id, person());
    const insert = withUser(org.sales2, (tx) => tx.insertInto("contacts").values({ organisation_id: org.organisationId, company_id: id, full_name: "Sneaky", origin: "manual", created_by: org.sales2.userId }).execute());
    await expect(insert).rejects.toThrow(/row-level security/);
    const update = await withUser(org.sales2, (tx) => tx.updateTable("contacts").set({ notes: "changed" }).where("company_id", "=", id).executeTakeFirst());
    expect(Number(update.numUpdatedRows)).toBe(0);
  });

  it("needs a reason to close as lost, and moves stages only forward on its own", async () => {
    const id = await make();
    const contactId = await addContact(org.sales, id, person());
    expect(() => stageInput.parse({ stage: "lost", reason: "" })).toThrow();
    await setCompanyStage(org.sales, id, stageInput.parse({ stage: "proposal_requested", reason: "" }));
    await recordOutreach(org.sales, id, outcome({ contactId, channel: "phone", outcome: "spoke" }), MORNING);
    expect(await stage(id)).toBe("proposal_requested");
    const history = await withSystem((tx) => tx.selectFrom("company_stage_history").select(["from_stage", "to_stage"]).where("company_id", "=", id).orderBy("changed_at").execute());
    expect(history.map((h) => h.to_stage)).toEqual(["contact_identified", "proposal_requested"]);
  });
});

describe("suppression", () => {
  it("stops drafts, approvals and recorded contact, in the service and in the database", async () => {
    const id = await make();
    const contactId = await addContact(org.sales, id, person());
    const draftId = await createDraft(org.sales, id, draft({ contactId }));
    await addSuppression(org.sales, suppressionInput.parse({ kind: "email", value: " Layla@Acorn.ae ", channel: "email", reason: "Asked by phone" }));

    await expect(createDraft(org.sales, id, draft({ contactId }))).rejects.toMatchObject({ code: "forbidden", message: expect.stringContaining("Asked by phone") });
    await expect(approveDraft(org.sales, draftId)).rejects.toMatchObject({ code: "forbidden" });
    await expect(recordOutreach(org.sales, id, outcome({ contactId }), MORNING)).rejects.toMatchObject({ code: "forbidden" });
    // Bypassing the service does not help.
    const direct = withUser(org.sales, (tx) => tx.insertInto("outreach_drafts").values({ organisation_id: org.organisationId, company_id: id, contact_id: contactId, channel: "email", purpose: "x", subject: "x", body: "x", created_by: org.sales.userId }).execute());
    await expect(direct).rejects.toMatchObject({ code: "23514", message: "SUPPRESSED" });
    // The entry covers email only, so a call is still allowed. One for every channel stops the person entirely.
    await createDraft(org.sales, id, draft({ contactId, channel: "phone", subject: "" }));
    await addSuppression(org.sales, suppressionInput.parse({ kind: "email", value: "layla@acorn.ae", channel: null, reason: "Asked again" }));
    await expect(createDraft(org.sales, id, draft({ contactId, channel: "phone", subject: "" }))).rejects.toMatchObject({ code: "forbidden" });

    await expect(removeSuppression(org.sales, (await withSystem((tx) => tx.selectFrom("suppression_list").select("id").where("organisation_id", "=", org.organisationId).executeTakeFirstOrThrow())).id)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("follows a request not to be contacted, and stops the whole company when no person is named", async () => {
    const id = await make();
    const contactId = await addContact(org.sales, id, person());
    await recordOutreach(org.sales, id, outcome({ contactId, channel: "phone", outcome: "asked_no_contact" }), EVENING);
    const list = await withSystem((tx) => tx.selectFrom("suppression_list").select(["kind", "value", "channel"]).where("organisation_id", "=", org.organisationId).orderBy("kind").execute());
    expect(list).toEqual([{ kind: "email", value: "layla@acorn.ae", channel: null }, { kind: "phone", value: "+971501234567", channel: null }]);
    await expect(createDraft(org.sales, id, draft({ contactId, channel: "whatsapp", subject: "" }))).rejects.toMatchObject({ code: "forbidden" });

    const other = await make("birch.ae", "Birch");
    await recordOutreach(org.sales, other, outcome({ channel: "in_person", outcome: "asked_no_contact" }), MORNING);
    await expect(createDraft(org.sales, other, draft({ channel: "in_person", subject: "" }))).rejects.toMatchObject({ code: "forbidden" });
  });

  it("refuses calls outside calling hours", async () => {
    const id = await make();
    const contactId = await addContact(org.sales, id, person());
    await expect(recordOutreach(org.sales, id, outcome({ contactId, channel: "phone", outcome: "spoke" }), EVENING)).rejects.toMatchObject({ code: "forbidden", message: expect.stringContaining("09:00") });
    await recordOutreach(org.sales, id, outcome({ contactId, channel: "phone", outcome: "no_answer" }), MORNING);
    expect(await stage(id)).toBe("contacted");
  });
});

describe("outreach", () => {
  it("needs a lawful basis and an approval before anything counts as sent", async () => {
    const id = await make();
    const contactId = await addContact(org.sales, id, person({ lawfulBasis: "not_assessed", lawfulBasisNote: "" }));
    // Scores are kept once there is evidence to score.
    await addEvidence(org.sales, id, evidenceInput.parse({ kind: "service_fit", value: "Specifies lighting control", strength: "strong", projectStage: "unknown", sourceUrl: "", sourceNote: "Told us", statedOn: "" }));
    await expect(createDraft(org.sales, id, draft({ contactId }))).rejects.toMatchObject({ code: "invalid", message: expect.stringContaining("lawful basis") });
    await withSystem((tx) => tx.updateTable("contacts").set({ lawful_basis: "consent", lawful_basis_note: "Asked us to call" }).where("id", "=", contactId).execute());
    const draftId = await createDraft(org.sales, id, draft({ contactId }));
    await expect(recordOutreach(org.sales, id, outcome({ contactId, draftId }), MORNING)).rejects.toMatchObject({ code: "forbidden" });
    await approveDraft(org.sales, draftId);
    expect(await stage(id)).toBe("ready_for_outreach");
    await editDraft(org.sales, draftId, { subject: "New subject", body: "Changed" });
    await expect(recordOutreach(org.sales, id, outcome({ contactId, draftId }), MORNING)).rejects.toMatchObject({ code: "forbidden" });
    await approveDraft(org.sales, draftId);
    await recordOutreach(org.sales, id, outcome({ contactId, draftId }), EVENING);
    expect(await stage(id)).toBe("contacted");
    const view = await getSalesView(org.sales, id);
    expect(view.drafts[0]).toMatchObject({ id: draftId, status: "approved" });
    expect(view.drafts[0]!.sent_at).not.toBeNull();
    expect(await listMyDrafts(org.sales)).toEqual([]);
    // A reply counts towards readiness.
    await recordOutreach(org.sales, id, outcome({ contactId, outcome: "replied" }), MORNING);
    const score = await withSystem((tx) => tx.selectFrom("company_scores").select("breakdown").where("company_id", "=", id).where("is_current", "=", true).executeTakeFirstOrThrow());
    expect((score.breakdown as { readiness: { key: string; state: string }[] }).readiness.find((r) => r.key === "existing_relationship")!.state).toBe("yes");
  });

  it("lets Claude draft from evidence, and keeps only what the evidence backs", async () => {
    const id = await make();
    const contactId = await addContact(org.sales, id, person());
    await addEvidence(org.sales, id, evidenceInput.parse({ kind: "project", value: "Marina Villa, under construction", strength: "strong", projectStage: "construction", sourceUrl: "", sourceNote: "Their site", statedOn: "" }));
    const world: ContactWorld = {
      draft: (data, task) => {
        expect(task).not.toContain("layla@acorn.ae");
        const marina = data.evidence.find((e) => e.value.includes("Marina"))!.number;
        return draftReply({ subject: "Marina Villa", body: "Dear Layla Haddad,\nWe saw Marina Villa is under construction. Could we talk for 15 minutes?", evidence: [marina] });
      },
    };
    stub.respondWith(contactStub(world));
    const draftId = await createDraft(org.sales, id, draft({ contactId, write: true, subject: "", body: "" }));
    await runJob("outreach_draft_id", draftId);
    let saved = await withSystem((tx) => tx.selectFrom("outreach_drafts").selectAll().where("id", "=", draftId).executeTakeFirstOrThrow());
    // "15" appears nowhere in the evidence, so the draft is refused.
    expect(saved).toMatchObject({ writing: false, body: "", status: "draft" });
    expect(saved.error_message).toContain("15");

    world.draft = (data) => draftReply({ subject: "Marina Villa", body: "Dear Layla Haddad,\nWe saw Marina Villa is under construction. Could we talk briefly?", evidence: [data.evidence[0]!.number] });
    const second = await createDraft(org.sales, id, draft({ contactId, write: true, subject: "", body: "" }));
    await runJob("outreach_draft_id", second);
    saved = await withSystem((tx) => tx.selectFrom("outreach_drafts").selectAll().where("id", "=", second).executeTakeFirstOrThrow());
    expect(saved).toMatchObject({ writing: false, subject: "Marina Villa", status: "draft", error_message: null });
    expect(saved.evidence).toHaveLength(1);
    const usage = await withSystem((tx) => tx.selectFrom("provider_usage").select(["provider", "operation", "status"]).where("outreach_draft_id", "=", second).execute());
    expect(usage).toEqual([{ provider: "anthropic", operation: "draft", status: "settled" }]);
  });
});

describe("contact search", () => {
  const world: ContactWorld = {
    hunter: { "acorn.ae": [
      { value: "Sara@acorn.ae", type: "personal", provenance: "found", first_name: "Sara", last_name: "Nasser", position: "Project Manager", verification: { date: "2026-11-01", status: "valid" } },
      { value: "rami@acorn.ae", type: "personal", provenance: "inferred", first_name: "Rami", last_name: "Aziz", position: "Designer", verification: { date: "2026-11-01", status: "valid" } },
      { value: "info@acorn.ae", type: "generic" },
    ] },
    apollo: { "acorn.ae": [
      { id: "ap1", first_name: "Sara", last_name: "Nasser", title: "Project Manager", email: "sara@acorn.ae", email_status: "verified" },
      { id: "ap2", first_name: "Karim", last_name: "Fares", title: "Intern", email: "karim@acorn.ae", email_status: "verified" },
      { id: "ap3", first_name: "Huda", last_name: "Mansour", title: "Founder", email: "huda@acorn.ae", email_status: "extrapolated" },
    ] },
    verdicts: { "huda@acorn.ae": "valid", "rami@acorn.ae": "accept_all" },
  };

  it("finds people once each, and shows no guessed address as verified", async () => {
    stub.respondWith(contactStub(world));
    await saveContactSettings(org.admin, 2);
    const id = await make();
    await startContactSearch(org.sales, id);
    await expect(startContactSearch(org.sales, id)).rejects.toMatchObject({ code: "conflict" });
    const { id: searchId } = await withSystem((tx) => tx.selectFrom("contact_searches").select("id").where("company_id", "=", id).executeTakeFirstOrThrow());
    await runJob("contact_search_id", searchId);

    const { contacts, search } = await getSalesView(org.sales, id);
    expect(search).toMatchObject({ status: "completed", added: 3 });
    const byEmail = Object.fromEntries(contacts.map((c) => [c.email, c]));
    expect(Object.keys(byEmail).sort()).toEqual(["huda@acorn.ae", "rami@acorn.ae", "sara@acorn.ae"]);
    // Found and checked by Hunter.
    expect(byEmail["sara@acorn.ae"]).toMatchObject({ email_status: "verified", email_check: "valid", email_origin: "provider", lawful_basis: "not_assessed" });
    expect(byEmail["sara@acorn.ae"]!.providers).toEqual(["apollo", "hunter"]);
    // Guessed: never verified, whatever the provider says.
    expect(byEmail["rami@acorn.ae"]).toMatchObject({ email_status: "unverified", email_check: null, email_origin: "guessed" });
    expect(byEmail["huda@acorn.ae"]).toMatchObject({ email_status: "unverified", email_origin: "guessed" });
    // Decision-makers were revealed first, so the intern was not paid for.
    expect(stub.requests.filter((r) => r.path.startsWith("/api/v1/people/match")).map((r) => new URL(r.path, "http://x").searchParams.get("id"))).toEqual(["ap1", "ap3"]);
    expect(await stage(id)).toBe("contact_identified");

    const huda = contacts.find((c) => c.email === "huda@acorn.ae")!;
    await checkContactEmail(org.sales, id, huda.id);
    await runJob("contact_id", huda.id);
    expect(await contactRow(huda.id)).toMatchObject({ email_status: "verified", email_check: "valid" });
    await expect(checkContactEmail(org.sales, id, huda.id)).rejects.toMatchObject({ code: "conflict" });
    const rami = contacts.find((c) => c.email === "rami@acorn.ae")!;
    await checkContactEmail(org.sales, id, rami.id);
    await runJob("contact_id", rami.id);
    expect(await contactRow(rami.id)).toMatchObject({ email_status: "unverified", email_check: "accept_all" });
  });

  it("cannot mark an address verified without a check", async () => {
    const id = await make();
    const contactId = await addContact(org.sales, id, person());
    await expect(withSystem((tx) => tx.updateTable("contacts").set({ email_status: "verified", email_verified_at: new Date() }).where("id", "=", contactId).execute())).rejects.toThrow(/contacts_verified_needs_check/);
  });

  it("keeps what Hunter found when Apollo refuses the key", async () => {
    stub.respondWith(contactStub({ ...world, fail: (r) => (r.path.startsWith("/api/") ? { status: 401, body: {} } : undefined) }));
    const id = await make();
    await startContactSearch(org.sales, id);
    const { id: searchId } = await withSystem((tx) => tx.selectFrom("contact_searches").select("id").where("company_id", "=", id).executeTakeFirstOrThrow());
    await runJob("contact_search_id", searchId);
    const { search, contacts } = await getSalesView(org.sales, id);
    expect(search).toMatchObject({ status: "partial", added: 2 });
    expect(search!.error_message).toContain("Apollo");
    expect(contacts).toHaveLength(2);
    const apollo = await withSystem((tx) => tx.selectFrom("provider_configurations").select("suspended_at").where("organisation_id", "=", org.organisationId).where("provider", "=", "apollo").executeTakeFirstOrThrow());
    expect(apollo.suspended_at).not.toBeNull();
  });
});

describe("merging and personal data", () => {
  it("merges contacts that share an address", async () => {
    const keep = await make("cedar.ae", "Cedar Design");
    const drop = await make("cedar-design.ae", "Cedar Design LLC");
    const kept = await addContact(org.sales, keep, person({ email: "nour@cedar.ae", fullName: "Nour" }));
    const dropped = await addContact(org.sales, drop, person({ email: "Nour@cedar.ae", fullName: "Nour A." }));
    const draftId = await createDraft(org.sales, drop, draft({ contactId: dropped }));
    expect((await getSalesView(org.sales, keep)).contacts[0]!.elsewhere).toContain("Cedar Design LLC");
    const pair = (await listDuplicates(org.manager)).find((p) => [p.a_id, p.b_id].includes(drop))!;
    await mergeCompanies(org.manager, pair.id, keep);
    const view = await getSalesView(org.sales, keep);
    expect(view.contacts.map((c) => c.id)).toEqual([kept]);
    expect(view.drafts.map((d) => [d.id, d.contact_id])).toEqual([[draftId, kept]]);
  });

  it("finds and erases a person, keeping them off future lists", async () => {
    const id = await make();
    const contactId = await addContact(org.sales, id, person());
    await createDraft(org.sales, id, draft({ contactId }));
    await recordOutreach(org.sales, id, outcome({ contactId, channel: "phone", outcome: "spoke", notes: "Talked about villas" }), MORNING);
    await expect(findPersonalData(org.sales, "layla@acorn.ae")).rejects.toMatchObject({ code: "forbidden" });
    const found = await findPersonalData(org.admin, "Layla@acorn.ae");
    expect(found.contacts.map((c) => c.id)).toEqual([contactId]);
    expect(found.contacts[0]).toMatchObject({ outreach: 1, drafts: 1 });

    expect(await erasePeople(org.admin, [contactId], true)).toBe(1);
    const after = await findPersonalData(org.admin, "layla@acorn.ae");
    expect(after.contacts).toEqual([]);
    expect(after.suppressed.map((s) => s.kind)).toEqual(["email"]);
    const history = await withSystem((tx) => tx.selectFrom("outreach_history").select(["contact_id", "notes"]).where("company_id", "=", id).execute());
    expect(history).toEqual([{ contact_id: null, notes: null }]);
    const audit = await withSystem((tx) => tx.selectFrom("audit_logs").select(sql<string>`details::text`.as("d")).where("organisation_id", "=", org.organisationId).execute());
    expect(audit.map((a) => a.d).join()).not.toMatch(/layla|acorn\.ae|123 4567/i);
  });

  it("removes a contact and can stop further contact", async () => {
    const id = await make();
    const contactId = await addContact(org.sales, id, person());
    await deleteContact(org.sales, id, contactId, true);
    const again = await addContact(org.sales, id, person());
    await expect(createDraft(org.sales, id, draft({ contactId: again }))).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("tasks and pipeline", () => {
  it("lists due work for its owner and the companies being worked", async () => {
    const id = await make();
    const contactId = await addContact(org.sales, id, person());
    await expect(createTask(org.sales, id, taskInput.parse({ title: "Call back", dueOn: "2026-01-01", assignedTo: org.sales2.userId, contactId: null, notes: "" }))).rejects.toMatchObject({ code: "forbidden" });
    await createTask(org.sales, id, taskInput.parse({ title: "Call back", dueOn: "2026-01-01", assignedTo: null, contactId, notes: "" }));
    const { rows } = await listMyTasks(org.sales);
    expect(rows).toMatchObject([{ title: "Call back", overdue: true, contact_phone: "+971501234567", phone_suppressed: null }]);
    expect((await listMyTasks(org.sales2)).rows).toEqual([]);
    await expect(setTaskStatus(org.sales2, rows[0]!.id, "done")).rejects.toMatchObject({ code: "forbidden" });
    await setTaskStatus(org.sales, rows[0]!.id, "done");
    expect((await listMyTasks(org.sales)).rows).toEqual([]);

    const mine = await listPipeline(org.sales, pipelineFilters.parse({}));
    expect(mine.rows.map((r) => [r.id, r.stage])).toEqual([[id, "contact_identified"]]);
    expect((await listPipeline(org.sales2, pipelineFilters.parse({}))).rows).toEqual([]);
    expect((await listPipeline(org.sales2, pipelineFilters.parse({ owner: "all" }))).rows).toHaveLength(1);
    await setCompanyStage(org.sales, id, stageInput.parse({ stage: "lost", reason: "Chose another supplier" }));
    expect((await listPipeline(org.sales, pipelineFilters.parse({}))).closed).toEqual({ lost: 1 });
  });
});
