"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { limit } from "@/server/auth/rate-limit";
import { AppError } from "@/server/errors";
import { campaignInput, saveCampaign, setCampaignStatus } from "@/server/services/campaigns";
import { csvImportInput, previewCsv, startCsvImport, startUrlImport, urlImportInput } from "@/server/services/imports";
import { cancelRun, retryJob, reviewResults, startCampaignRun } from "@/server/services/runs";
import { asActor, id, lines, orNull, text } from "./run";

export async function saveCampaignAction(campaignId: string | null, form: FormData) {
  return asActor(async (actor) => {
    const input = campaignInput.parse({
      name: text(form, "name"), segmentId: text(form, "segmentId"), emirates: form.getAll("emirates"), city: text(form, "city"), district: text(form, "district"),
      languages: form.getAll("languages"), extraKeywords: lines(form, "extraKeywords"), excludedKeywords: lines(form, "excludedKeywords"),
      maxResults: text(form, "maxResults"), maxQueries: text(form, "maxQueries"), researchDepth: text(form, "researchDepth"),
      dailyCreditBudget: text(form, "dailyCreditBudget"), frequency: text(form, "frequency"), assignedTo: orNull(text(form, "assignedTo")),
    });
    return { redirectTo: `/discover/${await saveCampaign(actor, campaignId === null ? null : id(campaignId), input)}` };
  });
}

export async function setCampaignStatusAction(campaignId: string, status: "active" | "paused" | "archived") {
  return asActor(async (actor) => {
    await setCampaignStatus(actor, id(campaignId), z.enum(["active", "paused", "archived"]).parse(status));
    refresh();
  });
}

export async function runCampaignAction(campaignId: string, force: boolean) {
  return asActor(async (actor) => {
    await limit("run", actor.userId, 10);
    return { redirectTo: `/discover/runs/${await startCampaignRun(actor, id(campaignId), force === true)}` };
  });
}

export async function cancelRunAction(runId: string) {
  return asActor(async (actor) => {
    await cancelRun(actor, id(runId));
    refresh();
  });
}

export async function retryJobAction(jobId: string) {
  return asActor(async (actor) => {
    await limit("run", actor.userId, 10);
    await retryJob(actor, id(jobId));
    refresh();
  });
}

export async function reviewResultsAction(runId: string, resultIds: string[], decision: "accept" | "reject") {
  return asActor(async (actor) => {
    const ids = z.array(z.uuid()).min(1, "Select at least one result").max(100).parse(resultIds);
    const outcome = await reviewResults(actor, id(runId), ids, z.enum(["accept", "reject"]).parse(decision));
    refresh();
    return outcome;
  });
}

const uploaded = (form: FormData) => {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) throw new AppError("invalid", "Choose a CSV file.");
  return file;
};

export async function previewCsvAction(form: FormData) {
  return asActor((actor) => previewCsv(actor, uploaded(form)));
}

export async function importCsvAction(form: FormData) {
  return asActor(async (actor) => {
    await limit("import", actor.userId, 10);
    const mapping = Object.fromEntries([...form.entries()].flatMap(([key, value]) =>
      key.startsWith("map.") && typeof value === "string" && value !== "" ? [[key.slice(4), Number(value)]] : []));
    const input = csvImportInput.parse({
      mapping, segmentId: orNull(text(form, "segmentId")), sourceNote: text(form, "sourceNote"), licenceNote: text(form, "licenceNote"), issuer: text(form, "issuer"),
      exportAllowed: form.get("exportAllowed") === "on", lawfulUseConfirmed: form.get("lawfulUseConfirmed") === "on",
    });
    return { redirectTo: `/discover/runs/${await startCsvImport(actor, uploaded(form), input)}` };
  });
}

export async function importUrlsAction(form: FormData) {
  return asActor(async (actor) => {
    await limit("import", actor.userId, 10);
    const input = urlImportInput.parse({ urls: text(form, "urls"), segmentId: orNull(text(form, "segmentId")), sourceNote: text(form, "sourceNote") });
    return { redirectTo: `/discover/runs/${await startUrlImport(actor, input)}` };
  });
}
