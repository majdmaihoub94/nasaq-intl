import { z } from "zod";
import { EMIRATES } from "@/domain/geography";
import { authorise, type Actor } from "@/server/auth/permissions";
import { withUser } from "@/server/db/client";
import { AppError, isUniqueViolation, notFound } from "@/server/errors";
import { audit } from "@/server/repositories/audit";

const words = (max: number) => z.array(z.string().trim().min(2, "Each entry needs at least 2 characters").max(max)).max(60);

export const segmentInput = z.object({
  name: z.string().trim().min(2, "Enter a name").max(120),
  description: z.string().trim().max(1000),
  relevantServices: words(120),
  targetJobTitles: words(120),
  qualificationCriteria: words(300),
  partnershipOpportunities: z.string().trim().max(1000),
  outreachApproach: z.string().trim().max(1000),
  emirates: z.array(z.enum(EMIRATES)),
  priorityWeight: z.coerce.number().int().min(0).max(100),
  isActive: z.boolean(),
  keywordsEn: words(100),
  keywordsAr: words(100),
  excludedEn: words(100),
  excludedAr: words(100),
});

export async function listSegments(actor: Actor, activeOnly = false) {
  return withUser(actor, (tx) => tx.selectFrom("customer_segments as s").selectAll("s")
    .select((eb) => [
      eb.selectFrom("segment_keywords as k").select((e) => e.fn.countAll<number>().as("n")).whereRef("k.segment_id", "=", "s.id").where("k.kind", "=", "include").where("k.language", "=", "en").as("keywords_en"),
      eb.selectFrom("segment_keywords as k").select((e) => e.fn.countAll<number>().as("n")).whereRef("k.segment_id", "=", "s.id").where("k.kind", "=", "include").where("k.language", "=", "ar").as("keywords_ar"),
      eb.selectFrom("companies as c").select((e) => e.fn.countAll<number>().as("n")).whereRef("c.segment_id", "=", "s.id").where("c.merged_into_id", "is", null).as("companies"),
    ])
    .where("s.organisation_id", "=", actor.organisationId).$if(activeOnly, (q) => q.where("s.is_active", "=", true))
    .orderBy("s.priority_weight", "desc").orderBy("s.name").execute());
}

export async function getSegment(actor: Actor, id: string) {
  return withUser(actor, async (tx) => {
    const segment = await tx.selectFrom("customer_segments").selectAll().where("organisation_id", "=", actor.organisationId).where("id", "=", id).executeTakeFirst();
    if (!segment) return null;
    const keywords = await tx.selectFrom("segment_keywords").select(["kind", "language", "keyword"])
      .where("organisation_id", "=", actor.organisationId).where("segment_id", "=", id).orderBy("created_at").orderBy("id").execute();
    const pick = (kind: string, language: string) => keywords.filter((k) => k.kind === kind && k.language === language).map((k) => k.keyword);
    return { segment, keywordsEn: pick("include", "en"), keywordsAr: pick("include", "ar"), excludedEn: pick("exclude", "en"), excludedAr: pick("exclude", "ar") };
  });
}

export async function saveSegment(actor: Actor, id: string | null, input: z.infer<typeof segmentInput>): Promise<string> {
  authorise(actor, "segments.manage");
  const values = {
    name: input.name, description: input.description, relevant_services: input.relevantServices, target_job_titles: input.targetJobTitles,
    qualification_criteria: input.qualificationCriteria, partnership_opportunities: input.partnershipOpportunities, outreach_approach: input.outreachApproach,
    emirates: input.emirates, priority_weight: input.priorityWeight, is_active: input.isActive,
  };
  try {
    return await withUser(actor, async (tx) => {
      const org = actor.organisationId;
      const row = id
        ? await tx.updateTable("customer_segments").set(values).where("organisation_id", "=", org).where("id", "=", id).returning("id").executeTakeFirst()
        : await tx.insertInto("customer_segments").values({ ...values, organisation_id: org }).returning("id").executeTakeFirst();
      if (!row) throw notFound("The segment");
      await tx.deleteFrom("segment_keywords").where("organisation_id", "=", org).where("segment_id", "=", row.id).execute();
      const unique = (list: string[]) => [...new Map(list.map((k) => [k.toLowerCase(), k])).values()];
      const base = Date.now();
      const keywords = ([["include", "en", input.keywordsEn], ["include", "ar", input.keywordsAr], ["exclude", "en", input.excludedEn], ["exclude", "ar", input.excludedAr]] as const)
        // Increasing timestamps keep the order in which they were typed, which decides which are searched first.
        .flatMap(([kind, language, list]) => unique(list).map((keyword, i) => ({ organisation_id: org, segment_id: row.id, kind, language, keyword, created_at: new Date(base + i) })));
      if (keywords.length) await tx.insertInto("segment_keywords").values(keywords).execute();
      await audit(tx, { organisationId: org, actorId: actor.userId, action: id ? "segment.update" : "segment.create", entityType: "customer_segment", entityId: row.id });
      return row.id;
    });
  } catch (error) {
    if (isUniqueViolation(error, "customer_segments_name_key")) throw new AppError("conflict", "Another segment already has this name.");
    throw error;
  }
}
