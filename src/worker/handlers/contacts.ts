import type { Redis } from "ioredis";
import type { Selectable } from "kysely";
import { sql } from "kysely";
import { apolloOrigin, fullName, hunterOrigin, isDecisionRole, providerEmail, statusFromCheck } from "@/domain/contacts";
import { advance } from "@/domain/pipeline";
import { ProviderError } from "@/domain/providers/errors";
import { withSystem, type Tx } from "@/server/db/client";
import type { BackgroundJobs, ContactSearches, RunStatus } from "@/server/db/types";
import { apollo } from "@/server/providers/contacts/apollo";
import { hunter } from "@/server/providers/contacts/hunter";
import { recordActivity } from "@/server/repositories/audit";
import { BUDGET_STOPS } from "@/server/repositories/usage";
import { storeFoundContact } from "@/server/services/contacts";
import { rescoreCompany } from "@/server/services/scoring";
import { metered } from "../metered";
import type { JobContext, JobHandler } from "../runner";

type Search = Selectable<ContactSearches>;
/** Used when the segment names no roles. */
const DEFAULT_TITLES = ["owner", "founder", "managing director", "general manager", "director", "project manager", "procurement manager"];
const MAX_CANDIDATES = 25;

const searchRow = (tx: Tx, job: Pick<Selectable<BackgroundJobs>, "organisation_id" | "contact_search_id">) => {
  if (!job.contact_search_id) throw new Error("Job has no contact search");
  return tx.selectFrom("contact_searches").selectAll().where("organisation_id", "=", job.organisation_id).where("id", "=", job.contact_search_id);
};

/** Moves the company on once someone is found, on behalf of the person who asked. */
async function noteFound(tx: Tx, organisationId: string, companyId: string, actorId: string | null) {
  const company = await tx.selectFrom("companies").select(["id", "stage"]).where("organisation_id", "=", organisationId).where("id", "=", companyId).executeTakeFirst();
  const next = company ? advance(company.stage, "contact_identified") : null;
  if (!company || !next) return;
  await tx.updateTable("companies").set({ stage: next, stage_reason: null }).where("organisation_id", "=", organisationId).where("id", "=", companyId).execute();
  await tx.insertInto("company_stage_history").values({ organisation_id: organisationId, company_id: companyId, from_stage: company.stage, to_stage: next, reason: "contacts were found", changed_by: actorId }).execute();
}

async function finish(search: Search, problems: string[], cancelled: boolean): Promise<"succeeded" | "partial"> {
  return withSystem(async (tx) => {
    const now = await tx.selectFrom("contact_searches").selectAll().where("organisation_id", "=", search.organisation_id).where("id", "=", search.id).forUpdate().executeTakeFirst();
    if (!now) return "partial";
    const searched = now.hunter_done || now.apollo_candidates !== null;
    const status: RunStatus = cancelled ? "cancelled" : !searched ? "failed" : problems.length ? "partial" : "completed";
    await tx.updateTable("contact_searches").set({ status, stop_reason: problems.length ? "problems" : null, error_message: problems.join(" ") || null, finished_at: new Date() })
      .where("organisation_id", "=", search.organisation_id).where("id", "=", search.id).execute();
    if (now.status === "running" && searched) {
      if (now.added) await noteFound(tx, now.organisation_id, now.company_id, now.requested_by);
      await rescoreCompany(tx, now.organisation_id, now.company_id);
      await recordActivity(tx, {
        organisationId: now.organisation_id, companyId: now.company_id, actorId: now.requested_by, type: "contact",
        summary: `Searched for contacts: ${now.added} new, ${now.found - now.added} already known`,
      });
    }
    return status === "completed" ? "succeeded" : "partial";
  });
}

export function contactSearchHandler(redis: Redis): JobHandler {
  const work = async (context: JobContext, search: Search, problems: string[]) => {
    const org = search.organisation_id;
    const company = await withSystem((tx) => tx.selectFrom("companies as c").leftJoin("customer_segments as s", "s.id", "c.segment_id").select(["c.canonical_domain", "s.target_job_titles"])
      .where("c.organisation_id", "=", org).where("c.id", "=", search.company_id).executeTakeFirstOrThrow());
    const domain = company.canonical_domain;
    if (!domain) {
      problems.push("The company has no website, so contacts cannot be found by domain.");
      return;
    }
    const total = search.providers.length + search.max_reveals;
    let done = 0;
    const step = () => context.progress(++done, total);
    const count = (tx: Tx, outcome: "added" | "known") => tx.updateTable("contact_searches").set((eb) => ({ found: eb("found", "+", 1), added: eb("added", "+", outcome === "added" ? 1 : 0) }))
      .where("organisation_id", "=", org).where("id", "=", search.id).execute();
    /** One provider's failure is reported, and the other still runs. */
    const guarded = async (label: string, task: () => Promise<void>) => {
      try {
        await task();
      } catch (error) {
        if (!(error instanceof ProviderError) || error.retryable) throw error;
        problems.push(`${label}: ${error.message}.`);
      }
    };

    if (search.providers.includes("hunter")) {
      if (!search.hunter_done) await guarded("Hunter", async () => {
        const outcome = await metered(redis, context, { provider: "hunter", operation: "domain-search", credits: hunter.creditsPerRequest, contactSearchId: search.id },
          (signal) => hunter.domainSearch(domain, signal), (r) => ({ actualCredits: r.credits, httpStatus: r.httpStatus }),
          async (tx, { people }) => {
            // Shared addresses such as info@ belong to the company, not to a person.
            for (const p of people.filter((x) => x.personal)) {
              const origin = hunterOrigin(p.inferred ? "inferred" : "found");
              await count(tx, await storeFoundContact(tx, org, search.company_id, {
                fullName: fullName(p.firstName, p.lastName), jobTitle: p.position, phone: p.phone, linkedinUrl: p.linkedin,
                email: { value: p.email, origin, ...providerEmail({ origin, check: p.check, checkedAt: p.checkedAt }) },
                source: { provider: "hunter", ref: null, url: p.sourceUrl, details: { confidence: p.confidence, inferred: p.inferred, hunterCheck: p.check } },
              }));
            }
            await tx.updateTable("contact_searches").set({ hunter_done: true }).where("organisation_id", "=", org).where("id", "=", search.id).execute();
          });
        if ("stop" in outcome) problems.push(`Hunter: ${BUDGET_STOPS[outcome.stop]}.`);
      });
      await step();
    }

    if (search.providers.includes("apollo")) {
      await guarded("Apollo", async () => {
        let candidates = search.apollo_candidates as { id: string }[] | null;
        if (candidates === null) {
          const titles = company.target_job_titles?.length ? company.target_job_titles : DEFAULT_TITLES;
          const outcome = await metered(redis, context, { provider: "apollo", operation: "search", credits: 0, contactSearchId: search.id },
            (signal) => apollo.search(domain, titles, signal), (r) => ({ actualCredits: 0, httpStatus: r.httpStatus }),
            async (tx, { candidates: found }) => {
              // Decision-makers with an address on file first. Search order breaks ties.
              const ranked = found.map((c, i) => ({ c, i })).sort((a, b) => Number(isDecisionRole(b.c.title)) - Number(isDecisionRole(a.c.title)) || Number(b.c.hasEmail) - Number(a.c.hasEmail) || a.i - b.i)
                .slice(0, MAX_CANDIDATES).map(({ c }) => ({ id: c.id, title: c.title }));
              await tx.updateTable("contact_searches").set({ apollo_candidates: JSON.stringify(ranked) }).where("organisation_id", "=", org).where("id", "=", search.id).execute();
              candidates = ranked;
            });
          if ("stop" in outcome) {
            problems.push(`Apollo: ${BUDGET_STOPS[outcome.stop]}.`);
            return;
          }
        }
        await step();
        const revealed = new Set(search.revealed);
        for (const candidate of candidates ?? []) {
          if (revealed.size >= search.max_reveals) break;
          if (revealed.has(candidate.id)) continue;
          const outcome = await metered(redis, context, { provider: "apollo", operation: "reveal", credits: 1, contactSearchId: search.id },
            (signal) => apollo.reveal(candidate.id, signal), (r) => ({ httpStatus: r.httpStatus }),
            async (tx, { person }) => {
              const name = person ? person.name ?? fullName(person.firstName, person.lastName) : null;
              if (person && (name || person.email)) {
                const origin = apolloOrigin(person.emailStatus);
                await count(tx, await storeFoundContact(tx, org, search.company_id, {
                  fullName: name, jobTitle: person.title, phone: null, linkedinUrl: person.linkedinUrl,
                  // Apollo's own "verified" is its claim, not our check, so the address starts unverified.
                  email: person.email ? { value: person.email, origin, ...providerEmail({ origin, check: null, checkedAt: null }) } : null,
                  source: { provider: "apollo", ref: person.id ?? candidate.id, url: null, details: { apolloEmailStatus: person.emailStatus } },
                }));
              }
              await tx.updateTable("contact_searches").set({ revealed: sql<string[]>`array_append(revealed, ${candidate.id})` }).where("organisation_id", "=", org).where("id", "=", search.id).execute();
            });
          if ("stop" in outcome) {
            problems.push(`Apollo: ${BUDGET_STOPS[outcome.stop]}. ${revealed.size} ${revealed.size === 1 ? "person was" : "people were"} revealed.`);
            return;
          }
          revealed.add(candidate.id);
          await step();
        }
      });
    }
  };

  return {
    async run(context) {
      const search = await withSystem(async (tx) => {
        const found = await searchRow(tx, context.job).forUpdate().executeTakeFirstOrThrow();
        await tx.updateTable("contact_searches").set({ status: "running", started_at: found.started_at ?? new Date(), finished_at: null, error_message: null, stop_reason: null })
          .where("organisation_id", "=", found.organisation_id).where("id", "=", found.id).execute();
        return found;
      });
      const problems: string[] = [];
      await work(context, search, problems);
      return finish(search, problems, false);
    },
    async abandon(job, outcome, message) {
      const search = await withSystem((tx) => searchRow(tx, job).executeTakeFirst());
      if (search) await finish(search, outcome === "cancelled" ? [] : [message], outcome === "cancelled");
    },
  };
}

/** Asks Hunter whether one contact's mailbox exists. */
export function emailCheckHandler(redis: Redis): JobHandler {
  const contactRow = (tx: Tx, job: Pick<Selectable<BackgroundJobs>, "organisation_id" | "contact_id">) => {
    if (!job.contact_id) throw new Error("Job has no contact");
    return tx.selectFrom("contacts").select(["id", "company_id", "email", "full_name"]).where("organisation_id", "=", job.organisation_id).where("id", "=", job.contact_id);
  };
  const note = (organisationId: string, contact: { company_id: string; full_name: string | null }, actorId: string | null, summary: string) =>
    withSystem((tx) => recordActivity(tx, { organisationId, companyId: contact.company_id, actorId, type: "contact", summary: `${summary}${contact.full_name ? ` for ${contact.full_name}` : ""}` }));
  return {
    async run(context) {
      const { job, signal, sleep } = context;
      const contact = await withSystem((tx) => contactRow(tx, job).executeTakeFirst());
      if (!contact?.email) return "succeeded";
      const email = contact.email;
      try {
        const outcome = await metered(redis, context, { provider: "hunter", operation: "verify", credits: hunter.creditsPerRequest, contactId: contact.id },
          (s) => hunter.verify(email, AbortSignal.any([signal, s]), sleep), (r) => ({ actualCredits: r.credits, httpStatus: r.httpStatus }),
          async (tx, { check }) => {
            const status = statusFromCheck(check);
            const checkedAt = new Date();
            // Only the address that was checked. If someone changed it meanwhile, the answer is about another one.
            await tx.updateTable("contacts").set({ email_check: check, email_checked_at: checkedAt, email_status: status, email_verified_at: status === "verified" ? checkedAt : null })
              .where("organisation_id", "=", job.organisation_id).where("id", "=", contact.id).where(sql<boolean>`lower(email) = ${email.toLowerCase()}`).execute();
            await rescoreCompany(tx, job.organisation_id, contact.company_id);
            await recordActivity(tx, { organisationId: job.organisation_id, companyId: contact.company_id, actorId: job.created_by, type: "contact",
              summary: `Checked an email address${contact.full_name ? ` for ${contact.full_name}` : ""}: ${{ verified: "verified", invalid: "it does not exist", unverified: "could not be confirmed", unknown: "not checked" }[status]}` });
          });
        if ("stop" in outcome) {
          await note(job.organisation_id, contact, job.created_by, `Email check not made. ${BUDGET_STOPS[outcome.stop]}`);
          return "partial";
        }
        return "succeeded";
      } catch (error) {
        if (!(error instanceof ProviderError) || error.kind !== "invalid") throw error;
        await note(job.organisation_id, contact, job.created_by, `Email check refused. ${error.message}`);
        return "partial";
      }
    },
    async abandon(job, outcome, message) {
      const contact = await withSystem((tx) => contactRow(tx, job).executeTakeFirst());
      if (contact) await note(job.organisation_id, contact, job.created_by, outcome === "cancelled" ? "Email check cancelled" : `Email check failed. ${message}`);
    },
  };
}
