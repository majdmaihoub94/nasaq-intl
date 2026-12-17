import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { cancelRunAction, retryJobAction } from "@/app/actions/discovery";
import { ActionButton } from "@/components/app/action-button";
import { AutoRefresh } from "@/components/app/client-bits";
import { Empty, Notice, PageHeader, Pagination, Panel, Section, Status, Table, TableWrap, Td, Th } from "@/components/app/page";
import { DECISION_LABELS, ORIGIN_LABELS, RUN_STATUS_LABELS } from "@/domain/labels";
import { personName } from "@/lib/format";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { workerState } from "@/server/queue/redis";
import { getRun, listResults, RESULTS_PAGE } from "@/server/services/runs";
import { cn } from "cn";
import { ResultTable } from "./result-table";
import { getT, pageTitle } from "@/app/locale";

export const generateMetadata = pageTitle("Run");

const SHOWS = ["needs_review", "accepted", "rejected", "error", "pending"] as const;

export default async function RunPage({ params, searchParams }: PageProps<"/discover/runs/[runId]">) {
  const actor = await requireActor();
  const t = await getT();
  const { runId } = await params;
  const query = await searchParams;
  const data = z.uuid().safeParse(runId).success ? await getRun(actor, runId) : null;
  if (!data) notFound();
  const { run, job, queries, credits, counts, created } = data;
  const active = run.status === "queued" || run.status === "running";
  const show = z.enum(SHOWS).nullable().catch(null).parse(query.show ?? null);
  const page = z.coerce.number().int().min(1).max(10_000).catch(1).parse(query.page ?? 1);
  const [results, worker] = await Promise.all([listResults(actor, runId, show, page), active ? workerState() : "online"]);
  const total = show ? (counts[show] ?? 0) : Object.values(counts).reduce<number>((a, b) => a + (b ?? 0), 0);
  const mine = can(actor, "jobs.manage_any") || job?.created_by === actor.userId;
  const kind = run.kind === "campaign" ? null : t(ORIGIN_LABELS[run.kind]);
  const done = job?.progress_done ?? 0;
  const of = job?.progress_total ?? 0;
  const link = (next: string | null, p = 1) => {
    const q = new URLSearchParams({ ...(next ? { show: next } : {}), ...(p > 1 ? { page: String(p) } : {}) }).toString();
    return `/discover/runs/${runId}${q ? `?${q}` : ""}`;
  };
  const cancelling = Boolean(active && job?.cancel_requested_at);
  return (
    <>
      <AutoRefresh active={active} />
      <PageHeader
        back={run.campaign_id ? { href: `/discover/${run.campaign_id}`, label: run.campaign_name ?? t("Campaign") } : { href: "/discover", label: t("Discover") }}
        title={kind ?? t("Campaign run")}
        description={<>{t.dateTime(run.created_at)}{t.locale === "ar" ? "، " : ", "}{run.trigger === "scheduled" ? t("scheduled") : <>{t("by")} <bdi>{personName(run.requester_name, run.requester_email)}</bdi></>}{run.source_note ? <>. {t("Source:")} <bdi>{run.source_note}</bdi></> : null}</>}>
        {active && mine ? <ActionButton variant="outline" disabled={cancelling} action={cancelRunAction.bind(null, runId)} success={t("Cancelling")}>{cancelling ? t("Cancelling…") : t("Cancel run")}</ActionButton> : null}
        {job?.status === "dead_letter" && mine ? <ActionButton action={retryJobAction.bind(null, job.id)} success={t("Trying again")}>{t("Try again")}</ActionButton> : null}
      </PageHeader>

      {active && worker === "offline" ? <Notice title={t("The background worker is not running")}>{t("This run is saved and will start when the worker does.")}</Notice> : null}
      {active && worker === "unknown" ? <Notice title={t("The job queue cannot be reached")}>{t("This run is saved and will start when the queue recovers.")}</Notice> : null}
      {job?.status === "retrying" ? <Notice title={t("Waiting to try again")}>{job.error_message ? `${t.message(job.error_message)}. ` : ""}{t("Attempt {n} of {total}.", { n: job.attempts, total: job.max_attempts })}</Notice> : null}
      {!active && run.error_message ? <Notice tone={run.status === "failed" ? "bad" : "warn"} title={run.status === "failed" ? t("This run failed") : run.status === "cancelled" ? t("This run was cancelled") : t("This run stopped early")}>{t.message(run.error_message)}. {t("Anything found before that is kept.")}</Notice> : null}

      <Panel className="mb-6 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span role="status"><Status value={run.status} label={t(RUN_STATUS_LABELS[run.status])} /></span>
          <span className="text-muted-foreground tabular-nums">{t("{n} of {total}", { n: done, total: run.kind === "campaign" ? t.count(of, "search", "searches") : t.count(of, "row") })}</span>
        </div>
        <progress value={of ? done : 0} max={of || 1} aria-label={t("Progress")} className="mt-2 block h-1.5 w-full appearance-none overflow-hidden rounded-full bg-muted [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary" />
        <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-3">
          {([[t("New companies"), created], [t("Already known"), (counts.accepted ?? 0) - created], [t("To review"), counts.needs_review ?? 0], [t("Rejected"), counts.rejected ?? 0], ...(counts.error ? [[t("Errors"), counts.error]] : []), ...(run.kind === "campaign" ? [[t("Credits used"), credits]] : [])] as [string, number][])
            .map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="text-base font-semibold tabular-nums">{t.number(value)}</dd></div>)}
        </dl>
      </Panel>

      <Section title={t("Results")}>
        <nav aria-label={t("Filter results")} className="mb-3 flex flex-wrap gap-1">
          {([null, ...SHOWS.filter((s) => counts[s] || s === show)] as const).map((s) => (
            <Link key={s ?? "all"} href={link(s)} scroll={false} aria-current={s === show ? "page" : undefined}
              className={cn("rounded-md px-2.5 py-1 text-muted-foreground hover:bg-accent max-md:py-2", s === show && "bg-accent font-medium text-foreground")}>
              {s ? t(DECISION_LABELS[s]) : t("All")} {s ? <span className="tabular-nums">{t.number(counts[s] ?? 0)}</span> : null}
            </Link>
          ))}
        </nav>
        {results.length ? (
          <>
            <ResultTable runId={runId} reviewable={run.kind === "campaign" && can(actor, "results.review")} rows={results.map((r) => ({
              id: r.id, title: r.title, url: r.url, domain: r.domain, snippet: r.snippet, reasons: r.reasons, decision: r.decision, score: r.relevance_score,
              companyId: r.company_id, companyName: r.company_name, companyEstablished: r.name_established ?? true, isNew: r.is_new_company,
            }))} />
            <Pagination page={page} pageSize={RESULTS_PAGE} total={total} href={(p) => link(show, p)} />
          </>
        ) : <Empty title={active ? t("No results yet") : show ? t("No results here") : t("Nothing was found")}>{active ? t("Results appear as each search finishes.") : show ? null : t("Try broader keywords or more emirates.")}</Empty>}
      </Section>

      {queries.length ? (
        <details className="mt-6"><summary className="cursor-pointer text-base font-semibold">{t("Searches")}</summary>
          <div className="mt-2"><TableWrap label={t("Searches")}><Table>
            <thead><tr><Th>{t("Search")}</Th><Th>{t("Status")}</Th><Th className="text-end">{t("Results")}</Th><Th className="text-end">{t("Credits")}</Th></tr></thead>
            <tbody>{queries.map((q) => (
              <tr key={q.id}><Td dir="auto">{q.query}{q.error_message ? <span className="block text-destructive">{t.message(q.error_message)}</span> : null}</Td>
                <Td><Status value={q.status} label={t.in("search", { pending: "Waiting", done: "Done", failed: "Failed", skipped: "Skipped" }[q.status])} /></Td>
                <Td className="text-end tabular-nums">{q.status === "done" ? q.result_count : ""}</Td><Td className="text-end tabular-nums">{q.credits ?? ""}</Td></tr>
            ))}</tbody>
          </Table></TableWrap></div>
        </details>
      ) : null}
    </>
  );
}
