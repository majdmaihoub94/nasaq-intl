import { sql } from "kysely";
import { z } from "zod";
import { CLOSED_STAGES, WORKING_STAGES } from "@/domain/pipeline";
import type { Actor } from "@/server/auth/permissions";
import { withUser } from "@/server/db/client";

export const pipelineFilters = z.object({
  owner: z.union([z.literal("me"), z.literal("all"), z.uuid()]).catch("me"),
});

/** Companies being worked, by stage, with the last contact and the next step. */
export async function listPipeline(actor: Actor, filters: z.infer<typeof pipelineFilters>) {
  return withUser(actor, async (tx) => {
    const org = actor.organisationId;
    let query = tx.selectFrom("companies as c").leftJoin("profiles as p", "p.id", "c.owner_id")
      .leftJoin("company_scores as cs", (join) => join.onRef("cs.company_id", "=", "c.id").on("cs.is_current", "=", true))
      .select(["c.id", "c.name", "c.name_established", "c.stage", "c.owner_id", "c.updated_at", "p.full_name as owner_name", "p.email as owner_email", "cs.overall_priority"])
      .select((eb) => [
        eb.selectFrom("outreach_history as h").select("h.performed_at").whereRef("h.company_id", "=", "c.id").orderBy("h.performed_at", "desc").limit(1).as("last_contact"),
        eb.selectFrom("tasks as t").select("t.title").whereRef("t.company_id", "=", "c.id").where("t.status", "=", "open").orderBy(sql`t.due_at asc nulls last`).limit(1).as("next_task"),
        eb.selectFrom("tasks as t").select("t.due_at").whereRef("t.company_id", "=", "c.id").where("t.status", "=", "open").orderBy(sql`t.due_at asc nulls last`).limit(1).as("next_due"),
        eb.selectFrom("company_stage_history as s").select("s.changed_at").whereRef("s.company_id", "=", "c.id").orderBy("s.changed_at", "desc").limit(1).as("stage_since"),
      ])
      .where("c.organisation_id", "=", org).where("c.merged_into_id", "is", null).where("c.stage", "in", [...WORKING_STAGES]);
    if (filters.owner === "me") query = query.where("c.owner_id", "=", actor.userId);
    else if (filters.owner !== "all") query = query.where("c.owner_id", "=", filters.owner);
    const rows = await query.orderBy(sql`cs.overall_priority desc nulls last`).orderBy("c.updated_at", "desc").limit(500).execute();

    let closed = tx.selectFrom("companies as c").select(["c.stage"]).select((eb) => eb.fn.countAll<number>().as("n"))
      .where("c.organisation_id", "=", org).where("c.merged_into_id", "is", null).where("c.stage", "in", [...CLOSED_STAGES])
      .where((eb) => eb.exists(eb.selectFrom("company_stage_history as s").select("s.id").whereRef("s.company_id", "=", "c.id").whereRef("s.to_stage", "=", "c.stage")
        .where("s.changed_at", ">", sql<Date>`now() - interval '90 days'`)));
    if (filters.owner === "me") closed = closed.where("c.owner_id", "=", actor.userId);
    else if (filters.owner !== "all") closed = closed.where("c.owner_id", "=", filters.owner);
    const outcomes = await closed.groupBy("c.stage").execute();
    return { rows, closed: Object.fromEntries(outcomes.map((o) => [o.stage, o.n])) as Partial<Record<(typeof CLOSED_STAGES)[number], number>> };
  });
}
