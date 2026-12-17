import { describe, expect, it } from "vitest";
import { parseCsv, readImportRow, readUrlLines, suggestMapping } from "@/domain/discovery/csv";
import { estimateRun, planQueries, type PlanInput } from "@/domain/discovery/plan";
import { assessCandidate, nameFromTitle, type RelevanceContext } from "@/domain/discovery/relevance";
import { nextRunAt, startOfUaeDay, startOfUaeMonth } from "@/domain/discovery/schedule";
import { findEmirates, parseEmirate } from "@/domain/geography";
import { DEFAULT_SEGMENTS } from "@/domain/segments/defaults";

describe("planQueries", () => {
  const input: PlanInput = { keywords: { en: ["interior designer", "fit out"], ar: ["مصمم داخلي"] }, languages: ["en", "ar"], emirates: ["dubai", "sharjah"], city: null, district: null, maxQueries: 100, offset: 0 };
  it("covers every place before moving to the next keyword", () => {
    const plan = planQueries(input);
    expect(plan.totalCombinations).toBe(6);
    expect(plan.queries.map((q) => q.query)).toEqual([
      "interior designer Dubai UAE", "مصمم داخلي دبي الإمارات", "interior designer Sharjah UAE", "مصمم داخلي الشارقة الإمارات", "fit out Dubai UAE", "fit out Sharjah UAE",
    ]);
  });
  it("respects the limit and continues from the offset", () => {
    const first = planQueries({ ...input, maxQueries: 4 }).queries;
    const second = planQueries({ ...input, maxQueries: 4, offset: 4 }).queries;
    expect(first).toHaveLength(4);
    expect(second.slice(0, 2).map((q) => q.query)).toEqual(["fit out Dubai UAE", "fit out Sharjah UAE"]);
    expect(second[2]).toEqual(first[0]);
  });
  it("does not repeat a place or a query", () => {
    const plan = planQueries({ ...input, keywords: { en: ["fit out", "Fit Out "], ar: [] }, languages: ["en"], emirates: ["dubai"], city: "dubai", district: "Al Quoz" });
    expect(plan.queries.map((q) => q.query)).toEqual(["fit out Al Quoz dubai UAE"]);
  });
  it("returns nothing without keywords", () => expect(planQueries({ ...input, keywords: { en: [], ar: [] } })).toEqual({ queries: [], totalCombinations: 0 }));
  it("prices the run", () => expect(estimateRun(10, "advanced", 0.008)).toEqual({ credits: 20, costUsd: 0.16 }));
});

describe("assessCandidate", () => {
  const context: RelevanceContext = { keywords: ["interior design"], excludedKeywords: ["course"], emirates: ["dubai"], excludedDomains: ["yellowpages.ae"] };
  const assess = (title: string, url: string, snippet = "") => assessCandidate({ title, url, snippet, providerScore: 0.8 }, context);

  it("accepts a company's own UAE site", () => {
    const a = assess("Example | Interior Design in Dubai", "https://example.ae/");
    expect(a.decision).toBe("accepted");
    expect(a.emirates).toEqual(["dubai"]);
  });
  it.each([
    ["Top 10 interior design companies in Dubai", "https://somewhere.ae/", "List or directory page"],
    ["أفضل 10 شركات تصميم", "https://somewhere.ae/", "List or directory page"],
    ["Interior design jobs in Dubai", "https://somewhere.ae/", "Job listing"],
    ["Interior design", "https://www.yellowpages.ae/x", "Excluded website"],
    ["Interior design", "https://linkedin.com/company/x", "Social or shared platform, not a company website"],
    ["Interior design", "https://x.gov.ae/", "Government or education website"],
    ["Interior design", "https://example.ae/profile.pdf", "Document, not a web page"],
    ["Interior design course", "https://example.ae/", 'Title contains excluded keyword "course"'],
    ["Interior design", "javascript:alert(1)", "Not a usable web address"],
  ])("rejects %s at %s", (title, url, reason) => expect(assess(title, url)).toMatchObject({ decision: "rejected", reasons: [reason] }));
  it("sends articles and weak matches to review", () => {
    expect(assess("Interior design in Dubai", "https://example.ae/blog/trends").decision).toBe("needs_review");
    expect(assess("Interior design studio", "https://example.com/").decision).toBe("needs_review");
  });
  it("needs more than a mention of the UAE to accept a foreign address", () => {
    expect(assess("Interior design", "https://example.com/", "Serving the UAE").decision).toBe("needs_review");
    expect(assess("Interior design", "https://example.com/", "Serving Dubai").decision).toBe("accepted");
  });
  it("rejects pages with no relation", () => expect(assess("Best cat food", "https://cats.example.org/a/b/c").decision).toBe("rejected"));
});

describe("nameFromTitle", () => {
  it.each([
    ["Interior Design Dubai | Example Studio", "examplestudio.ae", "Example Studio"],
    ["Welcome to Example - Fit Out", "example.ae", "Example"],
    ["Luxury interiors in Dubai", "example.ae", null],
    ["Home", "example.ae", null],
  ])("%s", (title, domain, name) => expect(nameFromTitle(title, domain)).toBe(name));
});

describe("emirates", () => {
  it("finds names in both languages without partial matches", () => {
    expect(findEmirates("Offices in Dubai and الشارقة")).toEqual(["dubai", "sharjah"]);
    expect(findEmirates("Dubailand")).toEqual([]);
  });
  it("returns null when unclear", () => {
    expect(parseEmirate("RAK")).toBe("ras_al_khaimah");
    expect(parseEmirate("Dubai / Sharjah")).toBeNull();
    expect(parseEmirate("London")).toBeNull();
  });
});

describe("schedule", () => {
  it("uses UAE days and months", () => {
    const now = new Date("2026-06-30T21:30:00Z");
    expect(startOfUaeDay(now).toISOString()).toBe("2026-06-30T20:00:00.000Z");
    expect(startOfUaeMonth(now).toISOString()).toBe("2026-06-30T20:00:00.000Z");
  });
  it("plans the next run at 07:00 UAE time", () => {
    const from = new Date("2026-01-31T08:00:00Z");
    expect(nextRunAt("manual", from)).toBeNull();
    expect(nextRunAt("daily", from)?.toISOString()).toBe("2026-02-01T03:00:00.000Z");
    expect(nextRunAt("weekly", from)?.toISOString()).toBe("2026-02-07T03:00:00.000Z");
    expect(nextRunAt("monthly", from)?.toISOString()).toBe("2026-02-28T03:00:00.000Z");
    expect(nextRunAt("monthly", new Date("2026-12-31T08:00:00Z"))?.toISOString()).toBe("2027-01-31T03:00:00.000Z");
  });
});

describe("CSV", () => {
  it("reads delimiters, quotes and a byte order mark", () => {
    expect(parseCsv("﻿Name;Website\r\n\"Example; Studio\";example.ae\r\n")).toEqual({ headers: ["Name", "Website"], rows: [["Example; Studio", "example.ae"]] });
  });
  it.each([["", /header/], ["Name,Website\n", /no rows/], ["PK\u0000\u0001", /not a text file/], ['Name\n"broken', /could not be read/]])("refuses %j", (text, error) => expect(() => parseCsv(text)).toThrow(error));
  it("refuses too many rows", () => expect(() => parseCsv(`Name\n${"x\n".repeat(5001)}`)).toThrow(/limit/));
  it("does not suggest columns about people", () => {
    expect(suggestMapping(["Company Name", "Website", "Contact Email", "First Name", "Phone", "Emirate"])).toEqual({ name: 0, website: 1, phone: 4, emirate: 5 });
  });
  it("keeps only valid, mapped values and says what it dropped", () => {
    const { fields, notes, error } = readImportRow(["Example", "facebook.com/example", "123", "sara.ali@example.ae", "Atlantis"], { name: 0, website: 1, phone: 2, email: 3, emirate: 4 });
    expect(error).toBeNull();
    expect(fields).toMatchObject({ name: "Example", website: null, domain: null, phone: null, email: null, emirate: null });
    expect(notes).toHaveLength(4);
  });
  it("keeps a role mailbox", () => expect(readImportRow(["Example", "info@example.ae"], { name: 0, email: 1 }).fields.email).toBe("info@example.ae"));
  it("needs a name or a website", () => expect(readImportRow(["", "nonsense"], { name: 0, website: 1 }).error).toMatch(/name or a valid website/));
  it("reads pasted addresses, dropping repeats", () => {
    const rows = readUrlLines("example.ae, Example LLC\nhttps://www.example.ae/contact\nnot valid\nfacebook.com/x");
    expect(rows.map((r) => [r.fields.domain, r.fields.name, r.error])).toEqual([
      ["example.ae", "Example LLC", null], [null, null, "Not a valid public web address"], [null, null, "Social or shared platform, not a company website"],
    ]);
  });
});

describe("default segments", () => {
  it("cover both languages without repeats", () => {
    expect(DEFAULT_SEGMENTS).toHaveLength(20);
    expect(new Set(DEFAULT_SEGMENTS.map((s) => s.name)).size).toBe(20);
  });
});
