import { importFieldsSchema } from "@/domain/discovery/csv";
import { withSystem } from "@/server/db/client";
import { log } from "@/server/log";
import { acceptResult } from "@/server/services/runs";
import type { JobHandler } from "../runner";
import { finishRun, loadRun } from "./run-state";

/** Ingests pending rows one transaction at a time, so one bad row cannot undo the others. */
export const importHandler: JobHandler = {
  async run({ job, signal, progress }) {
    const run = await loadRun(job);
    const organisationId = job.organisation_id;
    const rows = await withSystem((tx) => tx.selectFrom("discovery_results").select(["id", "decision"])
      .where("organisation_id", "=", organisationId).where("run_id", "=", run.id).orderBy("position").execute());
    const pending = rows.filter((r) => r.decision === "pending");
    let done = rows.length - pending.length;
    for (const { id } of pending) {
      signal.throwIfAborted();
      try {
        await withSystem(async (tx) => {
          const row = await tx.selectFrom("discovery_results").selectAll()
            .where("organisation_id", "=", organisationId).where("id", "=", id).where("decision", "=", "pending").forUpdate().executeTakeFirst();
          if (!row) return;
          const fields = importFieldsSchema.parse(row.fields);
          if (!fields.name && !fields.domain) {
            // Found unusable when the file was read. The reason is already stored.
            await tx.updateTable("discovery_results").set({ decision: "error" })
              .where("organisation_id", "=", organisationId).where("id", "=", id).execute();
            return;
          }
          await acceptResult(tx, { organisationId, actorId: run.requested_by, canAssign: true }, run, row);
        });
      } catch (error) {
        // 22 and 23 are PostgreSQL's data and constraint errors: this row is
        // the problem. Anything else is an outage and the job should retry.
        if (!/^2[23]/.test((error as { code?: string }).code ?? "")) throw error;
        log.warn("Import row failed", { runId: run.id, resultId: id, error });
        await withSystem((tx) => tx.updateTable("discovery_results").set({ decision: "error", reasons: ["This row could not be saved"] })
          .where("organisation_id", "=", organisationId).where("id", "=", id).execute());
      }
      done++;
      if (done % 25 === 0 || done === rows.length) await progress(done, rows.length);
    }
    return finishRun(run, { stopReason: null, message: null });
  },
  async abandon(job, outcome, message) {
    await finishRun(await loadRun(job, { reopen: false }), { stopReason: outcome, message });
  },
};
