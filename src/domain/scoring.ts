import { z } from "zod";
import type { Emirate } from "./geography";

/** Version 1 of the scoring rules. Stored at setup. */
export const DEFAULT_SCORING_RULES = {
  companyFit: { serviceCompatibility: 25, customerSegment: 20, partnershipPotential: 20, projectPortfolio: 20, geography: 15 },
  buyingIntent: { activeProject: 35, projectStage: 25, procurementEvidence: 20, recentActivity: 10, confirmedInterest: 10 },
  priorityWeights: { companyFit: 0.55, buyingIntent: 0.35, contactReadiness: 0.1 },
} as const;

const weight = z.number().int().min(0).max(100);
const share = z.number().min(0).max(1);
const total = (values: Record<string, number>) => Object.values(values).reduce((a, b) => a + b, 0);
export const scoringRulesSchema = z.object({
  companyFit: z.object({ serviceCompatibility: weight, customerSegment: weight, partnershipPotential: weight, projectPortfolio: weight, geography: weight })
    .refine((v) => total(v) === 100, "Company fit points must add up to 100"),
  buyingIntent: z.object({ activeProject: weight, projectStage: weight, procurementEvidence: weight, recentActivity: weight, confirmedInterest: weight })
    .refine((v) => total(v) === 100, "Buying intent points must add up to 100"),
  priorityWeights: z.object({ companyFit: share, buyingIntent: share, contactReadiness: share })
    .refine((v) => Math.abs(total(v) - 1) < 1e-6, "Priority weights must add up to 100%").refine((v) => v.companyFit + v.buyingIntent > 0, "Fit and intent cannot both be zero"),
});
export type ScoringRules = z.infer<typeof scoringRulesSchema>;

export type Factor = "service_compatibility" | "customer_segment" | "partnership_potential" | "project_portfolio" | "geography" | "active_project" | "procurement" | "recent_activity" | "confirmed_interest";
type Level = "high" | "medium" | "low";

export interface ScoredEvidence {
  id: string;
  field: string;
  value: string;
  confidence: Level;
  verification: "verified" | "unverified" | "disputed";
  factor: Factor | null;
  strength: "strong" | "partial" | "against" | null;
  projectStage: string | null;
  /** YYYY-MM-DD */
  statedOn: string | null;
  retrievedOn: string;
}
export interface ScoringInput {
  evidence: ScoredEvidence[];
  coverage: readonly Emirate[];
  phone: boolean;
}

export type FactorState = "supported" | "partial" | "against" | "conflicting" | "unknown";
export interface FactorResult { key: string; weight: number; points: number; state: FactorState; evidence: string[] }
export interface ReadinessResult { key: string; state: "yes" | "no" | "unknown"; evidence: string[] }
export interface Score {
  companyFit: number; buyingIntent: number; contactReadiness: number; overallPriority: number;
  evidenceCoverage: number; confidence: Level | null;
  fit: FactorResult[]; intent: FactorResult[]; readiness: ReadinessResult[];
  fitCoverage: number; intentCoverage: number;
}

/** News older than this says nothing about buying now. Measured from when the page was read, so the result never drifts. */
const PROJECT_MAX_MONTHS = 18;
const ACTIVITY_MAX_MONTHS = 12;

/** How much room there still is to specify automation. Handover and completed leave none. */
const STAGE_SUITABILITY: Record<string, number> = {
  concept: 0.5, architecture: 1, interior_design: 1, technical_specification: 1, mep_design: 1, procurement: 1, construction: 0.5, finishing: 0.5, handover: 0, completed: 0,
};
const DECISION_ROLE = /\b(?:owner|founder|ceo|coo|cto|md|chief|managing|director|partner|principal|head|president|general manager|(?:project|design|procurement|development|technical|facilities|operations) manager)\b|مدير|رئيس|مؤسس/iu;

const monthsBetween = (from: string, to: string) => {
  const [a, b] = [new Date(`${from}T00:00:00Z`), new Date(`${to}T00:00:00Z`)];
  return (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth();
};
const isHistorical = (e: ScoredEvidence, maxMonths: number) => e.statedOn !== null && monthsBetween(e.statedOn, e.retrievedOn) > maxMonths;
const isFinished = (e: ScoredEvidence) => e.projectStage === "completed" || e.projectStage === "handover";

type Vote = { id: string; level: number; confidence: Level; verified: boolean };

/** Weak evidence never earns full marks, unless a person has checked it. */
const vote = (e: ScoredEvidence, level: number): Vote => {
  const verified = e.verification === "verified";
  return { id: e.id, level: !verified && e.confidence === "low" ? Math.min(level, 0.5) : level, confidence: e.confidence, verified };
};

function combine(key: string, points: number, votes: Vote[]): FactorResult & { votes: Vote[] } {
  const support = Math.max(0, ...votes.map((v) => v.level));
  const against = votes.some((v) => v.level === 0 && (v.verified || v.confidence !== "low"));
  if (!votes.length || (support === 0 && !against)) return { key, weight: points, points: 0, state: "unknown", evidence: [], votes: [] };
  const level = support > 0 && against ? support / 2 : support;
  const state: FactorState = support === 0 ? "against" : against ? "conflicting" : support === 1 ? "supported" : "partial";
  return { key, weight: points, points: points * level, state, evidence: votes.map((v) => v.id), votes };
}

/** Pure: the same evidence and the same rules always give the same score. */
export function calculateScore(input: ScoringInput, rules: ScoringRules): Score {
  const usable = input.evidence.filter((e) => e.verification !== "disputed").sort((a, b) => (a.id < b.id ? -1 : 1));
  const strengthLevel = { strong: 1, partial: 0.5, against: 0 } as const;
  const by = (factor: Factor) => usable.filter((e) => e.factor === factor && e.strength !== null);
  const plain = (factor: Factor) => by(factor).map((e) => vote(e, strengthLevel[e.strength!]));

  const places = usable.filter((e) => e.field === "emirate");
  const geography = [
    ...plain("geography"),
    // Being elsewhere in the UAE is still reachable, only less convenient.
    ...places.map((e) => vote(e, (input.coverage as readonly string[]).includes(e.value) ? 1 : 0.5)),
  ];
  const { companyFit: f, buyingIntent: b, priorityWeights: w } = rules;
  const fit = [
    combine("service_compatibility", f.serviceCompatibility, plain("service_compatibility")),
    combine("customer_segment", f.customerSegment, plain("customer_segment")),
    combine("partnership_potential", f.partnershipPotential, plain("partnership_potential")),
    combine("project_portfolio", f.projectPortfolio, plain("project_portfolio")),
    combine("geography", f.geography, geography),
  ];

  // A finished or old project is a reference, not an opportunity. One without a date might be either.
  const current = (factor: Factor, maxMonths: number) => by(factor).filter((e) => !isFinished(e) && !isHistorical(e, maxMonths));
  const dated = (e: ScoredEvidence, level: number) => vote(e, e.statedOn || e.verification === "verified" ? level : Math.min(level, 0.5));
  const active = current("active_project", PROJECT_MAX_MONTHS);
  const intent = [
    combine("active_project", b.activeProject, active.map((e) => dated(e, strengthLevel[e.strength!]))),
    combine("project_stage", b.projectStage, active.filter((e) => e.strength !== "against" && e.projectStage !== null && e.projectStage in STAGE_SUITABILITY)
      .map((e) => dated(e, STAGE_SUITABILITY[e.projectStage!]!))),
    combine("procurement", b.procurementEvidence, current("procurement", PROJECT_MAX_MONTHS).map((e) => dated(e, strengthLevel[e.strength!]))),
    // Without a date, nothing can be called recent.
    combine("recent_activity", b.recentActivity, by("recent_activity").filter((e) => e.statedOn !== null && !isHistorical(e, ACTIVITY_MAX_MONTHS)).map((e) => vote(e, strengthLevel[e.strength!]))),
    combine("confirmed_interest", b.confirmedInterest, plain("confirmed_interest")),
  ];

  const people = usable.filter((e) => e.field === "person" && DECISION_ROLE.test(e.value));
  const emails = usable.filter((e) => e.field === "email");
  const item = (key: string, rows: ScoredEvidence[], yes: boolean): ReadinessResult => ({ key, state: yes ? "yes" : "unknown", evidence: rows.map((r) => r.id) });
  const checked = (rows: ScoredEvidence[]) => rows.filter((r) => r.verification === "verified");
  const readiness = [
    item("decision_maker", people, people.length > 0),
    item("role_verified", checked(people), checked(people).length > 0),
    item("email_verified", checked(emails), checked(emails).length > 0),
    item("phone_available", usable.filter((e) => e.field === "phone"), input.phone),
    // Recorded with contacts and outreach, which come later. Unknown, not absent.
    item("existing_relationship", [], false),
    item("permitted_channel", [], false),
  ];

  const sum = (rows: FactorResult[]) => Math.round(rows.reduce((a, r) => a + r.points, 0));
  const known = (rows: FactorResult[]) => rows.reduce((a, r) => a + (r.state === "unknown" ? 0 : r.weight), 0) / 100;
  const [companyFit, buyingIntent] = [sum(fit), sum(intent)];
  const contactReadiness = Math.round((readiness.filter((r) => r.state === "yes").length / readiness.length) * 100);
  const researched = w.companyFit + w.buyingIntent;
  const withoutContacts = (companyFit * w.companyFit + buyingIntent * w.buyingIntent) / researched;
  const weighted = companyFit * w.companyFit + buyingIntent * w.buyingIntent + contactReadiness * w.contactReadiness;

  const votes = [...fit, ...intent].flatMap((r) => r.votes);
  const average = votes.length ? votes.reduce((a, v) => a + (v.verified ? 1 : { high: 1, medium: 0.6, low: 0.2 }[v.confidence]), 0) / votes.length : null;
  const strip = (rows: (FactorResult & { votes: Vote[] })[]): FactorResult[] => rows.map(({ votes: _, ...r }) => r);
  const [fitCoverage, intentCoverage] = [known(fit), known(intent)];
  return {
    companyFit, buyingIntent, contactReadiness,
    // Missing contact details never lower a company. Having them can raise it.
    overallPriority: Math.round(Math.max(withoutContacts, weighted) * 100) / 100,
    evidenceCoverage: Math.round(((fitCoverage * w.companyFit + intentCoverage * w.buyingIntent) / researched) * 1000) / 1000,
    confidence: average === null ? null : average >= 0.8 ? "high" : average >= 0.5 ? "medium" : "low",
    fit: strip(fit), intent: strip(intent), readiness, fitCoverage, intentCoverage,
  };
}

const factorResult = z.object({ key: z.string(), weight: z.number(), points: z.number(), state: z.enum(["supported", "partial", "against", "conflicting", "unknown"]), evidence: z.array(z.string()) });
/** Stored beside the score, so an old score can always be explained. */
export const scoreBreakdownSchema = z.object({
  fit: z.array(factorResult), intent: z.array(factorResult),
  readiness: z.array(z.object({ key: z.string(), state: z.enum(["yes", "no", "unknown"]), evidence: z.array(z.string()) })),
  fitCoverage: z.number(), intentCoverage: z.number(), confidence: z.enum(["high", "medium", "low"]).nullable(),
});
export type ScoreBreakdown = z.infer<typeof scoreBreakdownSchema>;
