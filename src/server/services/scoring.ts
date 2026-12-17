import { sql } from "kysely";
import type { z } from "zod";
import { isDecisionRole } from "@/domain/contacts";
import { INITIAL_COVERAGE, parseEmirate } from "@/domain/geography";
import { calculateScore, scoreBreakdownSchema, scoringRulesSchema, type ScoreBreakdown } from "@/domain/scoring";
import { authorise, type Actor } from "@/server/auth/permissions";
import { withUser, type Tx } from "@/server/db/client";
import { AppError, isUniqueViolation } from "@/server/errors";
import { audit } from "@/server/repositories/audit";
import { insertJob } from "@/server/repositories/jobs";
import { markDispatched } from "./runs";

/**
 * Works out the score from the evidence as it stands. Runs in the transaction
 * that changed the evidence, so the two never disagree. A company nobody has
 * researched gets no score, because a zero would look like a judgement.
 */
export async function rescoreCompany(tx: Tx, organisationId: string, companyId: string): Promise<boolean> {
  await sql`select pg_advisory_xact_lock(hashtextextended(${`score:${companyId}`}, 0))`.execute(tx);
  const company = await tx.selectFrom("companies as c").leftJoin("customer_segments as s", "s.id", "c.segment_id")
    .select(["c.phone", "c.researched_at", "c.merged_into_id", "s.emirates"]).where("c.organisation_id", "=", organisationId).where("c.id", "=", companyId).executeTakeFirst();
  if (!company || company.merged_into_id) return false;
  const rows = await tx.selectFrom("company_evidence")
    .select(["id", "field", "value", "confidence", "verification", "factor", "strength", "project_stage",
      sql<string | null>`to_char(stated_on, 'YYYY-MM-DD')`.as("stated_on"), sql<string>`to_char(retrieved_at at time zone 'Asia/Dubai', 'YYYY-MM-DD')`.as("retrieved_on")])
    .where("organisation_id", "=", organisationId).where("company_id", "=", companyId).where("superseded_at", "is", null).execute();
  if (!company.researched_at && !rows.some((r) => r.factor)) return false;
  const contacts = await tx.selectFrom("contacts").select(["id", "job_title", "role_state", "email_status", "phone"])
    .select(sql<boolean>`lawful_basis <> 'not_assessed' and ((email is not null and private.suppression_reason(organisation_id, id, company_id, 'email') is null)
      or (phone is not null and private.suppression_reason(organisation_id, id, company_id, 'phone') is null))`.as("permitted"))
    .where("organisation_id", "=", organisationId).where("company_id", "=", companyId).execute();
  const replies = await tx.selectFrom("outreach_history").select("id").where("organisation_id", "=", organisationId).where("company_id", "=", companyId)
    .where("outcome", "in", ["spoke", "replied", "meeting_booked"]).execute();
  const rule = await tx.selectFrom("scoring_rules").select(["id", "rules"]).where("organisation_id", "=", organisationId).where("is_active", "=", true).executeTakeFirstOrThrow();

  const score = calculateScore({
    evidence: rows.map((r) => ({
      id: r.id, field: r.field, value: r.field === "emirate" ? (parseEmirate(r.value) ?? r.value) : r.value, confidence: r.confidence, verification: r.verification,
      factor: r.factor, strength: r.strength, projectStage: r.project_stage, statedOn: r.stated_on, retrievedOn: r.retrieved_on,
    })),
    coverage: company.emirates?.length ? company.emirates : INITIAL_COVERAGE,
    phone: company.phone !== null,
    contacts: contacts.map((c) => ({
      id: c.id, decisionMaker: isDecisionRole(c.job_title), roleConfirmed: c.role_state === "confirmed", emailVerified: c.email_status === "verified", phone: c.phone !== null, permitted: c.permitted,
    })),
    replies: replies.map((r) => r.id),
  }, scoringRulesSchema.parse(rule.rules));
  const breakdown: ScoreBreakdown = {
    fit: score.fit, intent: score.intent, readiness: score.readiness, fitCoverage: score.fitCoverage, intentCoverage: score.intentCoverage, confidence: score.confidence,
  };

  const current = await tx.selectFrom("company_scores").select(["id", "scoring_rule_id", "breakdown"]).where("organisation_id", "=", organisationId).where("company_id", "=", companyId)
    .where("is_current", "=", true).executeTakeFirst();
  const same = current?.scoring_rule_id === rule.id && JSON.stringify(scoreBreakdownSchema.parse(current.breakdown)) === JSON.stringify(scoreBreakdownSchema.parse(breakdown));
  if (same) return false;
  if (current) await tx.updateTable("company_scores").set({ is_current: false }).where("organisation_id", "=", organisationId).where("id", "=", current.id).execute();
  await tx.insertInto("company_scores").values({
    organisation_id: organisationId, company_id: companyId, scoring_rule_id: rule.id, company_fit: score.companyFit, buying_intent: score.buyingIntent,
    contact_readiness: score.contactReadiness, overall_priority: score.overallPriority, evidence_coverage: score.evidenceCoverage, breakdown: JSON.stringify(breakdown),
  }).execute();
  return true;
}

export async function listScoringRules(actor: Actor) {
  const rows = await withUser(actor, (tx) => tx.selectFrom("scoring_rules as r").leftJoin("profiles as p", "p.id", "r.created_by")
    .select(["r.id", "r.version", "r.rules", "r.is_active", "r.created_at", "p.full_name as creator_name", "p.email as creator_email"])
    .where("r.organisation_id", "=", actor.organisationId).orderBy("r.version", "desc").limit(50).execute());
  return rows.map((r) => ({ ...r, rules: scoringRulesSchema.parse(r.rules) }));
}

/** Adds a version and recalculates every score with it. Old versions stay, so old scores can be explained. */
export async function saveScoringRules(actor: Actor, rules: z.infer<typeof scoringRulesSchema>): Promise<void> {
  authorise(actor, "scoring.manage");
  const job = await withUser(actor, async (tx) => {
    const org = actor.organisationId;
    const latest = await tx.selectFrom("scoring_rules").select((eb) => eb.fn.max("version").as("version")).where("organisation_id", "=", org).executeTakeFirst();
    const version = (latest?.version ?? 0) + 1;
    await tx.updateTable("scoring_rules").set({ is_active: false }).where("organisation_id", "=", org).where("is_active", "=", true).execute();
    let rule: { id: string };
    try {
      rule = await tx.insertInto("scoring_rules").values({ organisation_id: org, version, rules: JSON.stringify(rules), is_active: true, created_by: actor.userId }).returning("id").executeTakeFirstOrThrow();
    } catch (error) {
      if (isUniqueViolation(error)) throw new AppError("conflict", "Someone else has just changed the rules. Reload the page and try again.");
      throw error;
    }
    await audit(tx, { organisationId: org, actorId: actor.userId, action: "scoring.update", entityType: "scoring_rule", entityId: rule.id, details: { version, rules } });
    return insertJob(tx, { organisationId: org, type: "scoring.recalculate", runId: null, idempotencyKey: rule.id, createdBy: actor.userId, progressTotal: 0 });
  });
  await markDispatched(actor, job);
}
