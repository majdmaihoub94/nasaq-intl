import type { Selectable } from "kysely";
import { withSystem } from "@/server/db/client";
import type { BackgroundJobs, RunStatus } from "@/server/db/types";

/** Loads the run and marks it running. A run being retried gets its unfinished parts back. */
export async function loadRun(job: Pick<Selectable<BackgroundJobs>, "organisation_id" | "run_id">, options: { reopen: boolean } = { reopen: true }) {
  if (!job.run_id) throw new Error("Job has no run");
  const runId = job.run_id;
  return withSystem(async (tx) => {
    const run = await tx.selectFrom("discovery_runs").selectAll()
      .where("organisation_id", "=", job.organisation_id).where("id", "=", runId).forUpdate().executeTakeFirstOrThrow();
    if (!options.reopen) return run;
    if (run.status !== "queued" && run.status !== "running") {
      await tx.updateTable("discovery_run_queries").set({ status: "pending", error_code: null, error_message: null })
        .where("organisation_id", "=", job.organisation_id).where("run_id", "=", runId).where("status", "in", ["failed", "skipped"]).execute();
    }
    await tx.updateTable("discovery_runs").set({ status: "running", started_at: run.started_at ?? new Date(), finished_at: null, stop_reason: null, error_message: null })
      .where("organisation_id", "=", job.organisation_id).where("id", "=", runId).execute();
    return run;
  });
}

/** Works out the final state from what was actually done. */
export async function finishRun(
  run: { id: string; organisation_id: string; campaign_id: string | null; kind: string },
  end: { stopReason: string | null; message: string | null },
): Promise<"succeeded" | "partial"> {
  return withSystem(async (tx) => {
    if (end.stopReason) {
      await tx.updateTable("discovery_run_queries").set({ status: "skipped" })
        .where("organisation_id", "=", run.organisation_id).where("run_id", "=", run.id).where("status", "=", "pending").execute();
    }
    let done: number;
    let failed: number;
    if (run.kind === "campaign") {
      const row = await tx.selectFrom("discovery_run_queries").select((eb) => [
        eb.fn.countAll<number>().filterWhere("status", "=", "done").as("done"),
        eb.fn.countAll<number>().filterWhere("status", "=", "failed").as("failed"),
      ]).where("organisation_id", "=", run.organisation_id).where("run_id", "=", run.id).executeTakeFirstOrThrow();
      ({ done, failed } = row);
    } else {
      const row = await tx.selectFrom("discovery_results").select((eb) => [
        eb.fn.countAll<number>().filterWhere("decision", "=", "accepted").as("done"),
        eb.fn.countAll<number>().filterWhere("decision", "=", "error").as("failed"),
      ]).where("organisation_id", "=", run.organisation_id).where("run_id", "=", run.id).executeTakeFirstOrThrow();
      ({ done, failed } = row);
    }
    // Reaching the requested number of results is success, not an interruption.
    const interrupted = end.stopReason !== null && end.stopReason !== "max_results";
    let status: RunStatus = "completed";
    if (end.stopReason === "cancelled") status = "cancelled";
    else if (done === 0 && (failed > 0 || interrupted)) status = "failed";
    else if (failed > 0 || interrupted) status = "partial";
    await tx.updateTable("discovery_runs").set({ status, stop_reason: end.stopReason, error_message: end.message, finished_at: new Date() })
      .where("organisation_id", "=", run.organisation_id).where("id", "=", run.id).execute();
    if (run.campaign_id) {
      await tx.updateTable("discovery_campaigns").set({ last_run_at: new Date() })
        .where("organisation_id", "=", run.organisation_id).where("id", "=", run.campaign_id).execute();
    }
    return status === "completed" ? "succeeded" : "partial";
  });
}
