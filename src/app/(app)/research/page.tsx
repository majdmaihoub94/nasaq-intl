import Link from "next/link";
import { cancelResearchAction } from "@/app/actions/research";
import { retryJobAction } from "@/app/actions/discovery";
import { ActionButton } from "@/components/app/action-button";
import { AutoRefresh, FilterBar } from "@/components/app/client-bits";
import { CompanyName, Empty, Notice, PageHeader, Pagination, Status, Table, TableWrap, Td, Th } from "@/components/app/page";
import { NativeSelect } from "@/components/ui/native-select";
import { RUN_STATUS_LABELS, TRIGGER_LABELS } from "@/domain/labels";
import { personName } from "@/lib/format";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { listResearch, RESEARCH_PAGE, researchFilters, researchProblems } from "@/server/services/research";
import { getT, pageTitle } from "@/app/locale";

export const generateMetadata = pageTitle("Research");

export default async function ResearchPage({ searchParams }: PageProps<"/research">) {
  const actor = await requireActor();
  const t = await getT();
  const params = await searchParams;
  const filters = researchFilters.parse({ show: params.show, page: params.page ?? 1 });
  const { rows, total } = await listResearch(actor, filters);
  const problems = researchProblems();
  const href = (page: number) => `/research?${new URLSearchParams({ ...(filters.show ? { show: filters.show } : {}), ...(page > 1 ? { page: String(page) } : {}) })}`;
  return (
    <>
      <AutoRefresh active={rows.some((r) => r.status === "queued" || r.status === "running")} every={4000} />
      <PageHeader title={t("Research")} description={t("Company websites being read, and what came of it. Start research from a company, or select several in the company list.")} />
      {problems.length ? <Notice title={t("Research is not configured")}>{problems.map((m) => t.message(m)).join(" ")}</Notice> : null}
      <FilterBar>
        <NativeSelect name="show" defaultValue={filters.show ?? ""} aria-label={t("Show")} className="md:w-48">
          <option value="">{t("All research")}</option><option value="active">{t("Waiting or running")}</option><option value="finished">{t("Completed")}</option><option value="failed">{t("Failed or cancelled")}</option>
        </NativeSelect>
      </FilterBar>
      {rows.length ? (
        <>
          <TableWrap label={t("Research")}><Table>
            <thead><tr><Th>{t("Company")}</Th><Th>{t("Status")}</Th><Th className="text-end">{t("Pages read")}</Th><Th className="text-end">{t("Claims")}</Th><Th className="text-end">{t("Cost")}</Th><Th>{t("Started by")}</Th><Th>{t("Requested")}</Th><Th><span className="sr-only">{t("Actions")}</span></Th></tr></thead>
            <tbody>{rows.map((r) => {
              const active = r.status === "queued" || r.status === "running";
              const mine = can(actor, "jobs.manage_any") || r.job_creator === actor.userId;
              const message = active && r.job_status === "retrying" ? `${t("Waiting to try again.")} ${r.job_error ? t.message(r.job_error) : ""}` : r.error_message ? t.message(r.error_message) : null;
              return (
                <tr key={r.id}>
                  <Td className="min-w-52"><Link href={`/companies/${r.company_id}`} className="font-medium hover:underline"><CompanyName name={r.name} established={r.name_established} /></Link>{message ? <span className={`block max-w-96 ${r.status === "failed" ? "text-destructive" : "text-muted-foreground"}`}>{message}</span> : null}</Td>
                  <Td><Status value={r.status} label={t(RUN_STATUS_LABELS[r.status])} />{r.status === "running" && r.progress_total ? <span className="block text-muted-foreground tabular-nums">{t("Step {done} of {total}", { done: r.progress_done, total: r.progress_total })}</span> : null}</Td>
                  <Td className="text-end tabular-nums">{r.pages_read}</Td><Td className="text-end tabular-nums">{r.claims_kept}</Td><Td className="text-end tabular-nums">{t.usd(r.cost ?? 0)}</Td>
                  <Td>{r.requester_email ? <bdi>{personName(r.requester_name, r.requester_email)}</bdi> : t(TRIGGER_LABELS[r.trigger])}</Td><Td className="whitespace-nowrap">{t.dateTime(r.created_at)}</Td>
                  <Td>{active && mine ? <ActionButton size="sm" variant="outline" disabled={r.cancel_requested_at !== null} action={cancelResearchAction.bind(null, r.id)} success={t("Cancelling")}>{r.cancel_requested_at ? t("Cancelling…") : t("Cancel")}</ActionButton>
                    : r.job_status === "dead_letter" && mine && r.job_id ? <ActionButton size="sm" variant="outline" action={retryJobAction.bind(null, r.job_id)} success={t("Trying again")}>{t("Try again")}</ActionButton> : null}</Td>
                </tr>
              );
            })}</tbody>
          </Table></TableWrap>
          <Pagination page={filters.page} pageSize={RESEARCH_PAGE} total={total} href={href} />
        </>
      ) : filters.show || filters.page > 1 ? <Empty title={t("Nothing here")} action={{ href: "/research", label: t("Show all research") }} />
        : <Empty title={t("No research yet")} action={{ href: "/companies", label: t("Choose companies") }}>{t("Open a company and choose Research website. Each one reads {pages} at most by default.", { pages: t.count(8, "page") })}</Empty>}
    </>
  );
}
