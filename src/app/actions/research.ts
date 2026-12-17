"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { scoringRulesSchema } from "@/domain/scoring";
import { addEvidence, evidenceInput, judgeEvidence, verdictInput } from "@/server/services/evidence";
import { BULK_LIMIT, cancelResearch, researchSettingsInput, saveResearchSettings, startBulkResearch, startResearch } from "@/server/services/research";
import { saveScoringRules } from "@/server/services/scoring";
import { asActor, id, text } from "./run";

export async function researchCompanyAction(companyId: string, force: boolean) {
  return asActor(async (actor) => {
    await startResearch(actor, id(companyId), force === true);
    refresh();
  });
}

export async function researchCompaniesAction(companyIds: string[]) {
  return asActor(async (actor) => {
    const result = await startBulkResearch(actor, z.array(z.uuid()).min(1).max(BULK_LIMIT).parse(companyIds));
    refresh();
    return result;
  });
}

export async function cancelResearchAction(runId: string) {
  return asActor(async (actor) => {
    await cancelResearch(actor, id(runId));
    refresh();
  });
}

export async function judgeEvidenceAction(companyId: string, evidenceId: string, verdict: string) {
  return asActor(async (actor) => {
    await judgeEvidence(actor, id(companyId), id(evidenceId), verdictInput.parse(verdict));
    refresh();
  });
}

export async function addEvidenceAction(companyId: string, form: FormData) {
  return asActor(async (actor) => {
    await addEvidence(actor, id(companyId), evidenceInput.parse({
      kind: text(form, "kind"), value: text(form, "value"), strength: text(form, "strength") || "strong", projectStage: text(form, "projectStage") || "unknown",
      sourceUrl: text(form, "sourceUrl"), sourceNote: text(form, "sourceNote"), statedOn: text(form, "statedOn"),
    }));
    refresh();
  });
}

export async function saveResearchSettingsAction(form: FormData) {
  return asActor(async (actor) => {
    await saveResearchSettings(actor, researchSettingsInput.parse({
      maxPages: text(form, "maxPages"), maxAttempts: text(form, "maxAttempts"), auto: form.get("auto") === "on", autoMinRelevance: text(form, "autoMinRelevance"),
    }));
    refresh();
  });
}

export async function saveScoringRulesAction(form: FormData) {
  return asActor(async (actor) => {
    const points = (group: string, names: string[]) => Object.fromEntries(names.map((n) => [n, Number(text(form, `${group}.${n}`) || NaN)]));
    const share = (name: string) => Number(text(form, `priorityWeights.${name}`) || NaN) / 100;
    await saveScoringRules(actor, scoringRulesSchema.parse({
      companyFit: points("companyFit", ["serviceCompatibility", "customerSegment", "partnershipPotential", "projectPortfolio", "geography"]),
      buyingIntent: points("buyingIntent", ["activeProject", "projectStage", "procurementEvidence", "recentActivity", "confirmedInterest"]),
      priorityWeights: { companyFit: share("companyFit"), buyingIntent: share("buyingIntent"), contactReadiness: share("contactReadiness") },
    }));
    refresh();
  });
}
