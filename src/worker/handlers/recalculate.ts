import { withSystem } from "@/server/db/client";
import { rescoreCompany } from "@/server/services/scoring";
import type { JobHandler } from "../runner";

/** Applies the active rules to every scored company. Repeating it changes nothing. */
export const recalculateHandler: JobHandler = {
  async run({ job, signal, progress }) {
    const organisationId = job.organisation_id;
    const companies = await withSystem((tx) => tx.selectFrom("company_scores").select("company_id").where("organisation_id", "=", organisationId).where("is_current", "=", true).orderBy("company_id").execute());
    for (const [i, { company_id }] of companies.entries()) {
      signal.throwIfAborted();
      await withSystem((tx) => rescoreCompany(tx, organisationId, company_id));
      if ((i + 1) % 25 === 0) await progress(i + 1, companies.length);
    }
    await progress(companies.length, companies.length);
    return "succeeded";
  },
  async abandon() {},
};
