"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import {
  addContact, checkContactEmail, contactInput, deleteContact, erasePeople, revealLimitInput, saveContactSettings, startContactSearch, updateContact,
} from "@/server/services/contacts";
import { approveDraft, createDraft, discardDraft, draftEdit, draftInput, editDraft, outreachInput, recordOutreach } from "@/server/services/outreach";
import { addSuppression, removeSuppression, suppressionInput } from "@/server/services/suppression";
import { createTask, setTaskStatus, taskInput, taskStatusInput } from "@/server/services/tasks";
import { asActor, id, orNull, text } from "./run";

const contactFields = (form: FormData) => contactInput.parse({
  fullName: text(form, "fullName"), jobTitle: text(form, "jobTitle"), email: text(form, "email"), phone: text(form, "phone"), linkedinUrl: text(form, "linkedinUrl"),
  roleConfirmed: form.get("roleConfirmed") === "on", lawfulBasis: text(form, "lawfulBasis") || "not_assessed", lawfulBasisNote: text(form, "lawfulBasisNote"), notes: text(form, "notes"),
});

export async function addContactAction(companyId: string, form: FormData) {
  return asActor(async (actor) => {
    await addContact(actor, id(companyId), contactFields(form));
    refresh();
  });
}

export async function updateContactAction(companyId: string, contactId: string, form: FormData) {
  return asActor(async (actor) => {
    await updateContact(actor, id(companyId), id(contactId), contactFields(form));
    refresh();
  });
}

export async function deleteContactAction(companyId: string, contactId: string, alsoSuppress: boolean) {
  return asActor(async (actor) => {
    await deleteContact(actor, id(companyId), id(contactId), alsoSuppress === true);
    refresh();
  });
}

export async function findContactsAction(companyId: string) {
  return asActor(async (actor) => {
    await startContactSearch(actor, id(companyId));
    refresh();
  });
}

export async function checkEmailAction(companyId: string, contactId: string) {
  return asActor(async (actor) => {
    await checkContactEmail(actor, id(companyId), id(contactId));
    refresh();
  });
}

export async function createDraftAction(companyId: string, write: boolean, form: FormData) {
  return asActor(async (actor) => {
    await createDraft(actor, id(companyId), draftInput.parse({
      contactId: orNull(text(form, "contactId")), channel: text(form, "channel"), language: text(form, "language") || "en", purpose: text(form, "purpose"),
      subject: text(form, "subject"), body: text(form, "body"), write: write === true,
    }));
    refresh();
  });
}

export async function editDraftAction(draftId: string, form: FormData) {
  return asActor(async (actor) => {
    await editDraft(actor, id(draftId), draftEdit.parse({ subject: text(form, "subject"), body: text(form, "body") }));
    refresh();
  });
}

export async function approveDraftAction(draftId: string) {
  return asActor(async (actor) => {
    await approveDraft(actor, id(draftId));
    refresh();
  });
}

export async function discardDraftAction(draftId: string) {
  return asActor(async (actor) => {
    await discardDraft(actor, id(draftId));
    refresh();
  });
}

export async function recordOutreachAction(companyId: string, form: FormData) {
  return asActor(async (actor) => {
    await recordOutreach(actor, id(companyId), outreachInput.parse({
      contactId: orNull(text(form, "contactId")), channel: text(form, "channel"), outcome: text(form, "outcome"), draftId: orNull(text(form, "draftId")), notes: text(form, "notes"),
    }));
    refresh();
  });
}

export async function createTaskAction(companyId: string, form: FormData) {
  return asActor(async (actor) => {
    await createTask(actor, id(companyId), taskInput.parse({
      title: text(form, "title"), dueOn: text(form, "dueOn"), assignedTo: orNull(text(form, "assignedTo")), contactId: orNull(text(form, "contactId")), notes: text(form, "notes"),
    }));
    refresh();
  });
}

export async function setTaskStatusAction(taskId: string, status: string) {
  return asActor(async (actor) => {
    await setTaskStatus(actor, id(taskId), taskStatusInput.parse(status));
    refresh();
  });
}

export async function addSuppressionAction(form: FormData) {
  return asActor(async (actor) => {
    await addSuppression(actor, suppressionInput.parse({ kind: text(form, "kind"), value: text(form, "value"), channel: orNull(text(form, "channel")), reason: text(form, "reason") }));
    refresh();
  });
}

export async function removeSuppressionAction(entryId: string) {
  return asActor(async (actor) => {
    await removeSuppression(actor, id(entryId));
    refresh();
  });
}

export async function erasePeopleAction(contactIds: string[], keepSuppressed: boolean) {
  return asActor(async (actor) => {
    const erased = await erasePeople(actor, z.array(z.uuid()).min(1, "Choose at least one person").max(100).parse(contactIds), keepSuppressed === true);
    refresh();
    return { erased };
  });
}

export async function saveContactSettingsAction(form: FormData) {
  return asActor(async (actor) => {
    await saveContactSettings(actor, revealLimitInput.parse(text(form, "maxReveals")));
    refresh();
  });
}
