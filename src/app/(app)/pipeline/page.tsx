import Link from "next/link";
import { FilterBar } from "@/components/app/client-bits";
import { CompanyName, Empty, PageHeader, Panel, Section } from "@/components/app/page";
import { NativeSelect } from "@/components/ui/native-select";
import { STAGE_LABELS } from "@/domain/labels";
import { CLOSED_STAGES, WORKING_STAGES } from "@/domain/pipeline";
import { personName } from "@/lib/format";
import { requireActor } from "@/server/auth/session";
import { listMembers } from "@/server/services/admin";
import { listPipeline, pipelineFilters } from "@/server/services/pipeline";
import { getT, pageTitle } from "@/app/locale";

export const generateMetadata = pageTitle("Pipeline");

const DAY = 86_400_000;
const CLOSED_TEXT = { won: "{count} won", lost: "{count} lost", nurture: "{count} in nurture", disqualified: "{count} not suitable" } as const;

export default async function PipelinePage({ searchParams }: PageProps<"/pipeline">) {
  const actor = await requireActor();
  const t = await getT();
  const params = await searchParams;
  const owner = Array.isArray(params.owner) ? params.owner[0] : params.owner;
  const filters = pipelineFilters.parse({ owner: owner ?? "me" });
  const [{ rows, closed }, members] = await Promise.all([listPipeline(actor, filters), listMembers(actor, true)]);
  // eslint-disable-next-line react-hooks/purity -- A server component renders once for each request.
  const now = Date.now();
  const byStage = WORKING_STAGES.map((stage) => ({ stage, rows: rows.filter((r) => r.stage === stage) })).filter((g) => g.rows.length);
  const closedText = CLOSED_STAGES.filter((s) => closed[s]).map((s) => t(CLOSED_TEXT[s], { count: closed[s] }));

  return (
    <>
      <PageHeader title={t("Pipeline")} description={`${t("{companies} being worked", { companies: t.count(rows.length, "company", "companies") })}${closedText.length ? `. ${t("Last 90 days: {summary}", { summary: t.join(closedText) })}` : ""}`} />
      <FilterBar>
        <NativeSelect name="owner" defaultValue={filters.owner === "me" ? "" : filters.owner} aria-label={t("Salesperson")} className="md:w-48">
          <option value="">{t("Mine")}</option><option value="all">{t("Everyone")}</option>
          {members.filter((m) => m.user_id !== actor.userId).map((m) => <option key={m.user_id} value={m.user_id}>{personName(m.full_name, m.email)}</option>)}
        </NativeSelect>
      </FilterBar>
      {byStage.length ? (
        <div className="grid gap-6">
          {byStage.map(({ stage, rows: group }) => (
            <Section key={stage} title={`${t(STAGE_LABELS[stage])} (${t.number(group.length)})`}>
              <Panel><ul className="divide-y">{group.map((r) => {
                const late = r.next_due && r.next_due.getTime() < now - DAY;
                const quiet = !r.next_task && (!r.last_contact || r.last_contact.getTime() < now - 14 * DAY);
                return (
                  <li key={r.id}>
                    <Link href={`/companies/${r.id}`} className="grid gap-0.5 px-3 py-2 hover:bg-accent sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-4">
                      <span className="min-w-0">
                        <span className="block truncate font-medium"><CompanyName name={r.name} established={r.name_established} /></span>
                        <span className="block truncate text-muted-foreground">
                          {filters.owner !== "me" ? <><bdi>{r.owner_id ? personName(r.owner_name, r.owner_email) : t("Unassigned")}</bdi> · </> : null}
                          {r.last_contact ? t("Last contact {date}", { date: t.date(r.last_contact) }) : t("Not contacted yet")}
                          {r.stage_since ? ` · ${t("in this stage since {date}", { date: t.date(r.stage_since) })}` : ""}
                        </span>
                      </span>
                      <span className="min-w-0 sm:text-end">
                        {r.next_task ? <><span className={late ? "block truncate text-destructive" : "block truncate"} dir="auto">{r.next_task}</span>{r.next_due ? <span className={late ? "block text-destructive" : "block text-muted-foreground"}>{t.date(r.next_due)}</span> : null}</>
                          : <span className={quiet ? "block text-warning" : "block text-muted-foreground"}>{t("No next step")}</span>}
                        {r.overall_priority !== null ? <span className="block text-muted-foreground tabular-nums">{t("Priority {score}", { score: Math.round(r.overall_priority) })}</span> : null}
                      </span>
                    </Link>
                  </li>
                );
              })}</ul></Panel>
            </Section>
          ))}
        </div>
      ) : (
        <Empty title={filters.owner === "me" ? t("You are not working any company yet") : t("Nobody is working these companies yet")} action={{ href: "/companies?owner=me", label: t("Your companies") }}>
          {t("A company joins the pipeline when it has a contact. Add one from its page.")}
        </Empty>
      )}
    </>
  );
}
