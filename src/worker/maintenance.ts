import { sql } from "kysely";
import { nextRunAt } from "@/domain/discovery/schedule";
import { withSystem } from "@/server/db/client";
import { AppError } from "@/server/errors";
import { log } from "@/server/log";
import { dispatch } from "@/server/queue/dispatch";
import { takeStrandedJobs, type QueuedJob } from "@/server/repositories/jobs";
import { createCampaignRun } from "@/server/services/runs";

/** Re-sends jobs that Redis lost or never received. */
export async function sweepJobs(): Promise<number> {
  const jobs = await withSystem((tx) => takeStrandedJobs(tx));
  for (const job of jobs) await dispatch(job);
  return jobs.length;
}

/** Starts campaigns whose time has come. Safe with several workers: each claims a different row. */
export async function startDueCampaigns(now = new Date()): Promise<number> {
  let started = 0;
  for (;;) {
    const outcome = await withSystem(async (tx): Promise<{ job: QueuedJob | null } | null> => {
      const campaign = await tx.selectFrom("discovery_campaigns").select(["id", "organisation_id", "frequency"])
        .where("status", "=", "active").where("next_run_at", "<=", now).orderBy("next_run_at").limit(1).forUpdate().skipLocked().executeTakeFirst();
      if (!campaign) return null;
      // Moved on first, so a campaign that cannot run does not block the others.
      await tx.updateTable("discovery_campaigns").set({ next_run_at: nextRunAt(campaign.frequency, now) })
        .where("organisation_id", "=", campaign.organisation_id).where("id", "=", campaign.id).execute();
      await sql`savepoint scheduled_run`.execute(tx);
      try {
        const { job } = await createCampaignRun(tx, { organisationId: campaign.organisation_id, campaignId: campaign.id, requestedBy: null, trigger: "scheduled", force: true });
        return { job };
      } catch (error) {
        await sql`rollback to savepoint scheduled_run`.execute(tx);
        if (!(error instanceof AppError)) throw error;
        log.warn("Scheduled campaign was skipped", { campaignId: campaign.id, reason: error.message });
        return { job: null };
      }
    });
    if (!outcome) return started;
    if (outcome.job) {
      await dispatch(outcome.job);
      started++;
    }
  }
}

/** Clears third-party text that has passed the organisation's retention period. */
export async function purgeExpiredText(): Promise<number> {
  const result = await withSystem((tx) => tx.updateTable("discovery_results as r").from("organisations as o")
    .set({ snippet: null }).whereRef("o.id", "=", "r.organisation_id").where("r.snippet", "is not", null)
    .where(sql<boolean>`r.retrieved_at < now() - make_interval(days => o.snippet_retention_days)`).executeTakeFirst());
  const pages = await withSystem((tx) => tx.updateTable("company_research_pages as p").from("organisations as o")
    .set({ content: null }).whereRef("o.id", "=", "p.organisation_id").where("p.content", "is not", null)
    .where(sql<boolean>`p.created_at < now() - make_interval(days => o.snippet_retention_days)`).executeTakeFirst());
  return Number(result.numUpdatedRows) + Number(pages.numUpdatedRows);
}
