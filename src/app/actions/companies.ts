"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { assignCompanies, claimCompany, companyInput, deleteCompany, dismissDuplicate, mergeCompanies, setCompanyStage, stageInput, updateCompany } from "@/server/services/companies";
import { asActor, id, orNull, text } from "./run";

export async function updateCompanyAction(companyId: string, form: FormData) {
  return asActor(async (actor) => {
    await updateCompany(actor, id(companyId), companyInput.parse({
      name: text(form, "name"), website: text(form, "website"), phone: text(form, "phone"), email: text(form, "email"), description: text(form, "description"),
      segmentId: orNull(text(form, "segmentId")), emirate: orNull(text(form, "emirate")),
    }));
    refresh();
  });
}

export async function setStageAction(companyId: string, form: FormData) {
  return asActor(async (actor) => {
    await setCompanyStage(actor, id(companyId), stageInput.parse({ stage: text(form, "stage"), reason: text(form, "reason") }));
    refresh();
  });
}

export async function claimCompanyAction(companyId: string) {
  return asActor(async (actor) => {
    await claimCompany(actor, id(companyId));
    refresh();
  });
}

export async function assignCompaniesAction(companyIds: string[], ownerId: string | null) {
  return asActor(async (actor) => {
    const ids = z.array(z.uuid()).min(1, "Select at least one company").max(200).parse(companyIds);
    const changed = await assignCompanies(actor, ids, ownerId === null ? null : id(ownerId));
    refresh();
    return { changed };
  });
}

export async function deleteCompanyAction(companyId: string) {
  return asActor(async (actor) => {
    await deleteCompany(actor, id(companyId));
    return { redirectTo: "/companies" };
  });
}

export async function dismissDuplicateAction(candidateId: string) {
  return asActor(async (actor) => {
    await dismissDuplicate(actor, id(candidateId));
    refresh();
  });
}

export async function mergeCompaniesAction(candidateId: string, keepId: string) {
  return asActor(async (actor) => {
    await mergeCompanies(actor, id(candidateId), id(keepId));
    refresh();
  });
}
