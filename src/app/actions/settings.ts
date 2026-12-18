"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { limit } from "@/server/auth/rate-limit";
import { addMember, changeMember, memberChange, memberInput, passwordInput, setMemberPassword, providerInput, resumeProvider, saveProvider } from "@/server/services/admin";
import { organisationInput, saveOrganisation } from "@/server/services/campaigns";
import { saveSegment, segmentInput } from "@/server/services/segments";
import { asActor, id, lines, text } from "./run";

const provider = z.enum(["tavily", "firecrawl", "anthropic"]);

export async function addMemberAction(form: FormData) {
  return asActor(async (actor) => {
    await limit("members", actor.userId, 20);
    await addMember(actor, memberInput.parse({ fullName: text(form, "fullName"), email: text(form, "email").trim(), password: text(form, "password"), role: text(form, "role") }));
    refresh();
  });
}

export async function setMemberPasswordAction(memberId: string, form: FormData) {
  return asActor(async (actor) => {
    await limit("members", actor.userId, 20);
    await setMemberPassword(actor, id(memberId), passwordInput.parse({ password: text(form, "password") }));
    refresh();
  });
}

export async function changeMemberAction(memberId: string, change: { role?: string; status?: string }) {
  return asActor(async (actor) => {
    await changeMember(actor, id(memberId), memberChange.parse(change));
    refresh();
  });
}

export async function saveProviderAction(providerId: string, form: FormData) {
  return asActor(async (actor) => {
    await saveProvider(actor, provider.parse(providerId), providerInput.parse({
      enabled: form.get("enabled") === "on", dailyCreditBudget: text(form, "dailyCreditBudget"), monthlyCreditBudget: text(form, "monthlyCreditBudget"),
      unitCostUsd: text(form, "unitCostUsd"), requestsPerMinute: text(form, "requestsPerMinute"),
    }));
    refresh();
  });
}

export async function resumeProviderAction(providerId: string) {
  return asActor(async (actor) => {
    await resumeProvider(actor, provider.parse(providerId));
    refresh();
  });
}

export async function saveOrganisationAction(form: FormData) {
  return asActor(async (actor) => {
    await saveOrganisation(actor, organisationInput.parse({ name: text(form, "name"), snippetRetentionDays: text(form, "snippetRetentionDays"), excludedDomains: lines(form, "excludedDomains") }));
    refresh();
  });
}

export async function saveSegmentAction(segmentId: string | null, form: FormData) {
  return asActor(async (actor) => {
    const saved = await saveSegment(actor, segmentId === null ? null : id(segmentId), segmentInput.parse({
      name: text(form, "name"), description: text(form, "description"), relevantServices: lines(form, "relevantServices"), targetJobTitles: lines(form, "targetJobTitles"),
      qualificationCriteria: lines(form, "qualificationCriteria"), partnershipOpportunities: text(form, "partnershipOpportunities"), outreachApproach: text(form, "outreachApproach"),
      emirates: form.getAll("emirates"), priorityWeight: text(form, "priorityWeight"), isActive: form.get("isActive") === "on",
      keywordsEn: lines(form, "keywordsEn"), keywordsAr: lines(form, "keywordsAr"), excludedEn: lines(form, "excludedEn"), excludedAr: lines(form, "excludedAr"),
    }));
    refresh();
    return { redirectTo: `/settings/segments/${saved}` };
  });
}
