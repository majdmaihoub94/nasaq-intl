import type { Metadata } from "next";
import Link from "next/link";
import { FilterBar } from "@/components/app/client-bits";
import { CompanyName, Empty, PageHeader, Panel, Section } from "@/components/app/page";
import { NativeSelect } from "@/components/ui/native-select";
import { STAGE_LABELS } from "@/domain/labels";
import { CLOSED_STAGES, WORKING_STAGES } from "@/domain/pipeline";
import { count, formatDate, personName } from "@/lib/format";
import { requireActor } from "@/server/auth/session";
import { listMembers } from "@/server/services/admin";
import { listPipeline, pipelineFilters } from "@/server/services/pipeline";

export const metadata: Metadata = { title: "Pipeline" };

const DAY = 86_400_000;

export default async function PipelinePage({ searchParams }: PageProps<"/pipeline">) {
  const actor = await requireActor();
  const params = await searchParams;
  const owner = Array.isArray(params.owner) ? params.owner[0] : params.owner;
  const filters = pipelineFilters.parse({ owner: owner ?? "me" });
  const [{ rows, closed }, members] = await Promise.all([listPipeline(actor, filters), listMembers(actor, true)]);
  // eslint-disable-next-line react-hooks/purity -- A server component renders once for each request.
  const now = Date.now();
  const byStage = WORKING_STAGES.map((stage) => ({ stage, rows: rows.filter((r) => r.stage === stage) })).filter((g) => g.rows.length);
  const closedText = CLOSED_STAGES.filter((s) => closed[s]).map((s) => `${closed[s]} ${s === "disqualified" ? "not suitable" : STAGE_LABELS[s].toLowerCase()}`);

  return (
    <>
      <PageHeader title="Pipeline" description={`${count(rows.length, "company", "companies")} being worked${closedText.length ? `. Last 90 days: ${closedText.join(", ")}` : ""}`} />
      <FilterBar>
        <NativeSelect name="owner" defaultValue={filters.owner === "me" ? "" : filters.owner} aria-label="Salesperson" className="md:w-48">
          <option value="">Mine</option><option value="all">Everyone</option>
          {members.filter((m) => m.user_id !== actor.userId).map((m) => <option key={m.user_id} value={m.user_id}>{personName(m.full_name, m.email)}</option>)}
        </NativeSelect>
      </FilterBar>
      {byStage.length ? (
        <div className="grid gap-6">
          {byStage.map(({ stage, rows: group }) => (
            <Section key={stage} title={`${STAGE_LABELS[stage]} (${group.length})`}>
              <Panel><ul className="divide-y">{group.map((r) => {
                const late = r.next_due && r.next_due.getTime() < now - DAY;
                const quiet = !r.next_task && (!r.last_contact || r.last_contact.getTime() < now - 14 * DAY);
                return (
                  <li key={r.id}>
                    <Link href={`/companies/${r.id}`} className="grid gap-0.5 px-3 py-2 hover:bg-accent sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-4">
                      <span className="min-w-0">
                        <span className="block truncate font-medium"><CompanyName name={r.name} established={r.name_established} /></span>
                        <span className="block truncate text-muted-foreground">
                          {filters.owner !== "me" ? <><bdi>{r.owner_id ? personName(r.owner_name, r.owner_email) : "Unassigned"}</bdi> · </> : null}
                          {r.last_contact ? `Last contact ${formatDate(r.last_contact)}` : "Not contacted yet"}
                          {r.stage_since ? ` · in this stage since ${formatDate(r.stage_since)}` : ""}
                        </span>
                      </span>
                      <span className="min-w-0 sm:text-right">
                        {r.next_task ? <span className={late ? "block truncate text-destructive" : "block truncate"} dir="auto">{r.next_task}{r.next_due ? `, ${formatDate(r.next_due)}` : ""}</span>
                          : <span className={quiet ? "block text-warning" : "block text-muted-foreground"}>No next step</span>}
                        {r.overall_priority !== null ? <span className="block text-muted-foreground tabular-nums">Priority {Math.round(r.overall_priority)}</span> : null}
                      </span>
                    </Link>
                  </li>
                );
              })}</ul></Panel>
            </Section>
          ))}
        </div>
      ) : (
        <Empty title={filters.owner === "me" ? "You are not working any company yet" : "Nobody is working these companies yet"} action={{ href: "/companies?owner=me", label: "Your companies" }}>
          A company joins the pipeline when it has a contact. Add one from its page.
        </Empty>
      )}
    </>
  );
}
