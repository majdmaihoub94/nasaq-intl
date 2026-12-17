import { describe, expect, it } from "vitest";
import { calculateScore, DEFAULT_SCORING_RULES, scoringRulesSchema, type ScoredEvidence, type ScoringInput } from "@/domain/scoring";

let n = 0;
const row = (over: Partial<ScoredEvidence>): ScoredEvidence => ({
  id: `e${String(++n).padStart(3, "0")}`, field: "description", value: "x", confidence: "high", verification: "unverified", factor: null, strength: null, projectStage: null, statedOn: null, retrievedOn: "2026-12-01", ...over,
});
const strong = (factor: NonNullable<ScoredEvidence["factor"]>, over: Partial<ScoredEvidence> = {}) => row({ factor, strength: "strong", ...over });
const score = (evidence: ScoredEvidence[], over: Partial<ScoringInput> = {}) => calculateScore({ evidence, coverage: ["dubai"], phone: false, ...over }, DEFAULT_SCORING_RULES);
const state = (s: ReturnType<typeof score>, key: string) => [...s.fit, ...s.intent].find((r) => r.key === key)!;

describe("scoring", () => {
  it("gives the same answer for the same evidence in any order", () => {
    const evidence = [strong("service_compatibility"), strong("customer_segment", { strength: "partial" }), strong("active_project", { statedOn: "2026-10-01", projectStage: "architecture" }), row({ field: "emirate", value: "dubai" })];
    expect(score([...evidence].reverse())).toEqual(score(evidence));
  });
  it("awards the specified points", () => {
    const full = score([
      ...(["service_compatibility", "customer_segment", "partnership_potential", "project_portfolio"] as const).map((f) => strong(f)), row({ field: "emirate", value: "dubai" }),
      strong("active_project", { statedOn: "2026-10-01", projectStage: "technical_specification" }), strong("procurement", { statedOn: "2026-10-01" }), strong("recent_activity", { statedOn: "2026-10-01" }), strong("confirmed_interest"),
    ]);
    expect(full).toMatchObject({ companyFit: 100, buyingIntent: 100, overallPriority: 100, evidenceCoverage: 1, confidence: "high" });
    expect(score([strong("service_compatibility"), row({ field: "emirate", value: "abu_dhabi" })])).toMatchObject({ companyFit: 33 });
  });
  it("tells unknown apart from evidence against", () => {
    const unknown = score([]);
    const against = score([strong("service_compatibility", { strength: "against" })]);
    expect([unknown.companyFit, against.companyFit]).toEqual([0, 0]);
    expect([state(unknown, "service_compatibility").state, state(against, "service_compatibility").state]).toEqual(["unknown", "against"]);
    expect([unknown.fitCoverage, against.fitCoverage, unknown.confidence]).toEqual([0, 0.25, null]);
    expect(state(score([strong("service_compatibility"), strong("service_compatibility", { strength: "against" })]), "service_compatibility")).toMatchObject({ state: "conflicting", points: 12.5 });
  });
  it("never presents a finished, old or undated project as a full opportunity", () => {
    const points = (over: Partial<ScoredEvidence>) => state(score([strong("active_project", over)]), "active_project").points;
    expect(points({ projectStage: "completed", statedOn: "2026-10-01" })).toBe(0);
    expect(points({ projectStage: "handover", statedOn: "2026-10-01" })).toBe(0);
    expect(points({ projectStage: "construction", statedOn: "2024-01-01" })).toBe(0);
    expect(points({ projectStage: "construction" })).toBe(17.5);
    expect(points({ projectStage: "construction", statedOn: "2026-10-01" })).toBe(35);
    expect(state(score([strong("recent_activity")]), "recent_activity").state).toBe("unknown");
  });
  it("limits weak evidence until a person has checked it, and ignores disputed evidence", () => {
    const points = (over: Partial<ScoredEvidence>) => state(score([strong("service_compatibility", over)]), "service_compatibility").points;
    expect([points({ confidence: "low" }), points({ confidence: "low", verification: "verified" }), points({ verification: "disputed" })]).toEqual([12.5, 25, 0]);
    // A weak claim against a company does not count as knowing.
    expect(state(score([strong("service_compatibility", { strength: "against", confidence: "low" })]), "service_compatibility").state).toBe("unknown");
  });
  it("does not lower priority when contacts are missing, and raises it when they are found", () => {
    const evidence = [strong("service_compatibility"), strong("customer_segment"), strong("partnership_potential")];
    const without = score(evidence);
    expect(without.contactReadiness).toBe(0);
    expect(without.overallPriority).toBeCloseTo((65 * 0.55) / 0.9, 1);
    const contacts = [row({ field: "person", value: "Sara Haddad, Managing Director", verification: "verified" }), row({ field: "email", value: "a@b.ae", verification: "verified" })];
    const withContacts = score([...evidence, ...contacts], { phone: true });
    expect(withContacts.contactReadiness).toBe(67);
    expect(withContacts.overallPriority).toBeGreaterThan(without.overallPriority);
    expect(withContacts.readiness.filter((r) => r.state === "unknown").map((r) => r.key)).toEqual(["existing_relationship", "permitted_channel"]);
    expect(score([row({ field: "person", value: "Ali, Site engineer" })]).readiness[0]!.state).toBe("unknown");
  });
  it("accepts only rules that add up", () => {
    expect(scoringRulesSchema.safeParse(DEFAULT_SCORING_RULES).success).toBe(true);
    expect(scoringRulesSchema.safeParse({ ...DEFAULT_SCORING_RULES, companyFit: { ...DEFAULT_SCORING_RULES.companyFit, geography: 20 } }).success).toBe(false);
    expect(scoringRulesSchema.safeParse({ ...DEFAULT_SCORING_RULES, priorityWeights: { companyFit: 0, buyingIntent: 0, contactReadiness: 1 } }).success).toBe(false);
  });
});
