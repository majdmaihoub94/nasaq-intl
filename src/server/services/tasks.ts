import { sql } from "kysely";
import { z } from "zod";
import { authorise, can, type Actor } from "@/server/auth/permissions";
import { withUser } from "@/server/db/client";
import { AppError, notFound } from "@/server/errors";
import { audit, recordActivity } from "@/server/repositories/audit";
import { requireWorkable } from "./companies";

/** A due date is a day in the UAE. Stored as the start of that day there. */
export const dueAt = (day: string) => new Date(`${day}T00:00:00+04:00`);

export const taskInput = z.object({
  title: z.string().trim().min(2, "Say what needs doing").max(200),
  dueOn: z.union([z.literal("").transform(() => null), z.iso.date("Enter a date")]),
  assignedTo: z.uuid().nullable(),
  contactId: z.uuid().nullable(),
  notes: z.string().trim().max(1000).transform((v) => v || null),
});

export async function createTask(actor: Actor, companyId: string, input: z.infer<typeof taskInput>) {
  const assignee = input.assignedTo ?? actor.userId;
  if (assignee !== actor.userId) authorise(actor, "tasks.assign");
  await withUser(actor, async (tx) => {
    await requireWorkable(tx, actor, companyId);
    const member = await tx.selectFrom("organisation_members").select("user_id").where("organisation_id", "=", actor.organisationId).where("user_id", "=", assignee).where("status", "=", "active").executeTakeFirst();
    if (!member) throw new AppError("invalid", "The selected person is not an active member.");
    if (input.contactId) {
      const contact = await tx.selectFrom("contacts").select("id").where("organisation_id", "=", actor.organisationId).where("company_id", "=", companyId).where("id", "=", input.contactId).executeTakeFirst();
      if (!contact) throw notFound("The contact");
    }
    const { id } = await tx.insertInto("tasks").values({
      organisation_id: actor.organisationId, company_id: companyId, contact_id: input.contactId, title: input.title, due_at: input.dueOn ? dueAt(input.dueOn) : null,
      notes: input.notes, assigned_to: assignee, created_by: actor.userId,
    }).returning("id").executeTakeFirstOrThrow();
    await recordActivity(tx, { organisationId: actor.organisationId, companyId, actorId: actor.userId, type: "task", summary: `Added a task: ${input.title}` });
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "task.create", entityType: "task", entityId: id, details: { companyId, assignedTo: assignee } });
  });
}

export const taskStatusInput = z.enum(["open", "done", "cancelled"]);

export async function setTaskStatus(actor: Actor, taskId: string, status: z.infer<typeof taskStatusInput>) {
  await withUser(actor, async (tx) => {
    const task = await tx.selectFrom("tasks").select(["id", "title", "status", "company_id", "assigned_to", "created_by"]).where("organisation_id", "=", actor.organisationId).where("id", "=", taskId).executeTakeFirst();
    if (!task) throw notFound("The task");
    if (!can(actor, "tasks.assign") && task.assigned_to !== actor.userId) throw new AppError("forbidden", "This task belongs to a colleague.");
    if (task.status === status) return;
    await tx.updateTable("tasks").set({ status, completed_at: status === "done" ? new Date() : null }).where("organisation_id", "=", actor.organisationId).where("id", "=", taskId).execute();
    if (task.company_id) {
      const did = { done: "Completed", cancelled: "Cancelled", open: "Reopened" }[status];
      await recordActivity(tx, { organisationId: actor.organisationId, companyId: task.company_id, actorId: actor.userId, type: "task", summary: `${did} the task: ${task.title}` });
    }
    await audit(tx, { organisationId: actor.organisationId, actorId: actor.userId, action: "task.status", entityType: "task", entityId: taskId, details: { from: task.status, to: status } });
  });
}

/** Open tasks for one person, oldest due first, with what is needed to act on them from a phone. */
export async function listMyTasks(actor: Actor, limit = 30) {
  return withUser(actor, async (tx) => {
    const rows = await tx.selectFrom("tasks as t").leftJoin("companies as c", "c.id", "t.company_id").leftJoin("contacts as p", "p.id", "t.contact_id")
      .select(["t.id", "t.title", "t.due_at", "t.notes", "t.company_id", "c.name as company_name", "c.name_established", "c.phone as company_phone",
        "p.id as contact_id", "p.full_name as contact_name", "p.job_title as contact_title", "p.phone as contact_phone"])
      .select(sql<boolean>`t.due_at < (date_trunc('day', now() at time zone 'Asia/Dubai') at time zone 'Asia/Dubai')`.as("overdue"))
      .select(sql<boolean>`t.due_at < (date_trunc('day', now() at time zone 'Asia/Dubai') at time zone 'Asia/Dubai') + interval '1 day'`.as("due_today"))
      .select(sql<string | null>`private.suppression_reason(t.organisation_id, t.contact_id, t.company_id, 'phone')`.as("phone_suppressed"))
      .where("t.organisation_id", "=", actor.organisationId).where("t.assigned_to", "=", actor.userId).where("t.status", "=", "open")
      .orderBy(sql`t.due_at asc nulls last`).orderBy("t.created_at").limit(limit + 1).execute();
    return { rows: rows.slice(0, limit), more: rows.length > limit };
  });
}
