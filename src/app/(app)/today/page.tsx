import { Building2, CalendarClock, ListChecks, Mail, Phone, Scale, TriangleAlert, UserPlus } from "lucide-react";
import Link from "next/link";
import { setTaskStatusAction } from "@/app/actions/sales";
import { ActionButton } from "@/components/app/action-button";
import { CompanyName, Empty, LinkPill, Notice, PageHeader, Panel, Section } from "@/components/app/page";
import { cn } from "cn";
import { getT, pageTitle } from "@/app/locale";
import { callingAllowed } from "@/domain/outreach";
import { PROVIDER_DEFAULTS } from "@/domain/providers/defaults";
import { CHANNEL_LABELS } from "@/domain/labels";
import { CALLING_RULE } from "@/domain/outreach";
import type { Translator } from "@/lib/i18n";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { getToday } from "@/server/services/admin";
import { listMyDrafts } from "@/server/services/outreach";
import { listMyTasks } from "@/server/services/tasks";

export const generateMetadata = pageTitle("Today");

type Today = Awaited<ReturnType<typeof getToday>>;

const ROW = "flex items-center justify-between gap-3 px-3.5 py-2.5 transition-colors hover:bg-white";
const chip = (tone: "bad" | "warn" | "neutral" | "info") => cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap",
  tone === "bad" && "bg-rose-50 text-rose-700", tone === "warn" && "bg-amber-50 text-amber-800", tone === "neutral" && "bg-slate-100 text-slate-600", tone === "info" && "bg-sky-50 text-sky-700");

/** A count at the top of the page, linking to its list. */
function Stat({ href, label, value, icon: Icon, tone }: { href: string; label: string; value: string; icon: typeof Mail; tone: string }) {
  return (
    <Link href={href} className="surface group flex items-center gap-3 rounded-2xl p-3.5 transition hover:-translate-y-0.5 hover:bg-white">
      <span aria-hidden className={cn("grid size-10 shrink-0 place-items-center rounded-xl", tone)}><Icon className="size-5" /></span>
      <span className="min-w-0">
        <span className="block text-xl leading-tight font-semibold tabular-nums">{value}</span>
        <span className="block truncate text-xs text-muted-foreground">{label}</span>
      </span>
    </Link>
  );
}

/** Priority as a coloured badge. */
const Score = ({ value }: { value: number }) => (
  <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl text-sm font-semibold tabular-nums", value >= 70 ? "bg-emerald-50 text-emerald-700" : value >= 40 ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-600")}>{Math.round(value)}</span>
);

function Queue({ rows, total, allHref, t }: { rows: Today["mine"]; total: number; allHref: string; t: Translator }) {
  return (
    <Panel>
      <ul className="divide-y">
        {rows.map((c) => (
          <li key={c.id}>
            <Link href={`/companies/${c.id}`} className={ROW}>
              <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent text-brand-teal"><Building2 className="size-4" /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium"><CompanyName name={c.name} established={c.name_established} /></span>
                <span className="block truncate text-xs text-muted-foreground">{[c.segment_name ?? t("No segment"), c.canonical_domain].filter(Boolean).join(" · ")}</span>
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">{t.date(c.created_at)}</span>
            </Link>
          </li>
        ))}
      </ul>
      {total > rows.length ? <p className="border-t px-3.5 py-2.5"><LinkPill href={allHref}>{t("See all {count}", { count: total })}</LinkPill></p> : null}
    </Panel>
  );
}

const NOT_CONFIGURED: Record<string, string> = {
  tavily: "URL and CSV imports work without it.", firecrawl: "Company research waits for it.", anthropic: "Company research and Claude drafts wait for it.",
  apollo: "Contact search uses Hunter alone, or contacts are added by hand.", hunter: "Contact search uses Apollo alone, and email checks wait for it.",
};

type Tasks = Awaited<ReturnType<typeof listMyTasks>>;

/** Due work, with a tap to call while calls are allowed. */
function MyTasks({ tasks, callingNow, t: tr }: { tasks: Tasks; callingNow: boolean; t: Translator }) {
  return (
    <Panel>
      <ul className="divide-y">{tasks.rows.map((t) => {
        const phone = t.phone_suppressed ? null : t.contact_phone ?? t.company_phone;
        return (
          <li key={t.id} className="grid gap-2 px-3.5 py-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium" dir="auto">{t.title}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {t.company_id ? <Link href={`/companies/${t.company_id}`} className="hover:underline"><CompanyName name={t.company_name ?? ""} established={t.name_established ?? false} /></Link> : null}
                  {t.contact_name ? <> · <bdi>{t.contact_name}</bdi></> : null}
                </p>
              </div>
              <span className={chip(t.overdue ? "bad" : t.due_today ? "warn" : "neutral")}>{t.due_at ? (t.overdue ? tr("Overdue, {date}", { date: tr.date(t.due_at) }) : t.due_today ? tr("Today") : tr.date(t.due_at)) : tr("No date")}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {phone ? (callingNow ? <a href={`tel:${phone}`} className="inline-flex h-8 items-center gap-1.5 rounded-[10px] bg-emerald-50 px-3 text-[0.8rem] font-medium text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100 max-md:h-9"><Phone aria-hidden className="size-3.5" /><span>{tr("Call")} <bdi dir="ltr">{phone}</bdi></span></a> : <span className="text-xs text-muted-foreground">{tr(CALLING_RULE)}</span>) : null}
              <ActionButton size="sm" variant="outline" action={setTaskStatusAction.bind(null, t.id, "done")} success={tr("Task done")}>{tr.in("button", "Done")}</ActionButton>
            </div>
          </li>
        );
      })}</ul>
      {tasks.more ? <p className="border-t px-3.5 py-2.5 text-xs text-muted-foreground">{tr("Only the {count} most urgent are shown.", { count: tasks.rows.length })}</p> : null}
    </Panel>
  );
}

export default async function TodayPage() {
  const actor = await requireActor();
  const [t, tasks, drafts, tr] = await Promise.all([getToday(actor), listMyTasks(actor), listMyDrafts(actor), getT()]);
  const callingNow = callingAllowed(new Date());
  const decisions = [
    ...t.review.map((r) => ({ key: r.run_id, href: `/discover/runs/${r.run_id}?show=needs_review`, title: tr("{results} to review", { results: tr.count(r.count, "search result") }), detail: `${r.campaign_name ?? tr("Import")}, ${tr.date(r.created_at)}` })),
    ...(t.duplicates && can(actor, "duplicates.resolve") ? [{ key: "duplicates", href: "/companies/duplicates", title: tr("{pairs} to review", { pairs: tr.count(t.duplicates, "possible duplicate") }), detail: tr("Decide whether each pair is one company") }] : []),
    ...t.failed.map((r) => ({ key: r.id, href: `/discover/runs/${r.id}`, title: r.status === "failed" ? tr("A run failed") : tr("A run stopped early"), detail: `${r.campaign_name ?? tr("Import")}: ${r.error_message ?? tr("some parts could not be completed")}` })),
    ...t.failedResearch.map((r) => ({ key: r.id, href: `/companies/${r.company_id}`, title: r.status === "failed" ? tr("Research failed") : tr("Research stopped early"), detail: `${r.name}: ${r.error_message ?? tr("some parts could not be completed")}` })),
  ];
  const taskSection = (className?: string) => (
    <Section id="tasks" className={className} title={tr("Your tasks ({count})", { count: `${tasks.rows.length}${tasks.more ? "+" : ""}` })}>
      {tasks.rows.length ? <MyTasks tasks={tasks} callingNow={callingNow} t={tr} /> : <Empty title={tr("No open tasks")} />}
    </Section>
  );
  const messageSection = (
    <Section id="messages" title={tr("Your messages")}>
      {drafts.length ? (
        <Panel><ul className="divide-y">{drafts.map((d) => (
          <li key={d.id}><Link href={`/companies/${d.company_id}`} className={ROW}>
            <span className="min-w-0">
              <span className="block truncate font-medium"><CompanyName name={d.company_name} established={d.name_established} /></span>
              <span className="block truncate text-xs text-muted-foreground">{tr(CHANNEL_LABELS[d.channel])}{d.full_name || d.job_title ? <> {tr("to")} <bdi>{d.full_name ?? d.job_title}</bdi></> : null}</span>
            </span>
            <span className={chip(d.error_message ? "bad" : d.writing ? "info" : d.status === "approved" ? "neutral" : "warn")}>{tr(d.writing ? "Being written" : d.error_message ? "Not written" : d.status === "approved" ? "Approved, not sent" : "To approve")}</span>
          </Link></li>
        ))}</ul></Panel>
      ) : <Empty title={tr("No messages waiting")} />}
    </Section>
  );
  return (
    <>
      <PageHeader title={tr("Today")} description={tr.day(new Date())} />
      {t.worker === "offline" ? <Notice title={tr("The background worker is not running")}>{tr("Searches, imports and research will wait until it starts.")}</Notice> : null}
      {t.worker === "unknown" ? <Notice title={tr("The job queue cannot be reached")}>{tr("New searches and imports are saved and will start when it recovers.")}</Notice> : null}
      {t.suspended.map((p) => (
        <Notice key={p.provider} tone="bad" title={tr("{provider} is suspended", { provider: PROVIDER_DEFAULTS[p.provider].label })}><span dir="auto">{p.suspended_reason}.</span> {can(actor, "providers.manage") ? <Link href="/settings/providers" className="underline">{tr("Open provider settings")}</Link> : tr("An administrator needs to fix this.")}</Notice>
      ))}
      {t.configurationProblems.length ? (
        <details className="group mb-4 rounded-2xl border border-amber-200 bg-amber-50/70">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-3.5 py-2.5 font-medium [&::-webkit-details-marker]:hidden">
            <TriangleAlert aria-hidden className="size-4 text-amber-600" />
            {t.configurationProblems.length === 1 ? tr("{provider} is not configured", { provider: PROVIDER_DEFAULTS[t.configurationProblems[0]!.provider].label }) : tr("{count} services are not configured", { count: t.configurationProblems.length })}
            <span className="ms-auto text-xs font-normal text-muted-foreground group-open:hidden">{tr("Show")}</span>
          </summary>
          <ul className="grid gap-2 border-t border-amber-200 px-3.5 py-3">{t.configurationProblems.map((p) => (
            <li key={p.provider}><span className="font-medium">{PROVIDER_DEFAULTS[p.provider].label}:</span> <span className="text-muted-foreground">{tr.message(p.problem)} {NOT_CONFIGURED[p.provider] ? tr(NOT_CONFIGURED[p.provider]!) : ""}</span></li>
          ))}</ul>
        </details>
      ) : null}

      {t.isEmpty && !decisions.length ? null : (
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <Stat href="#tasks" label={tr("Open tasks")} value={`${tasks.rows.length}${tasks.more ? "+" : ""}`} icon={ListChecks} tone="bg-sky-50 text-sky-700" />
          <Stat href="#messages" label={tr("Messages waiting")} value={String(drafts.length)} icon={Mail} tone="bg-violet-50 text-violet-700" />
          <Stat href="#decisions" label={tr("Needs a decision")} value={String(decisions.length)} icon={Scale} tone={decisions.length ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600"} />
          <Stat href="#mine" label={tr("Your new companies")} value={tr.number(t.mineCount)} icon={CalendarClock} tone="bg-emerald-50 text-emerald-700" />
          <Stat href="#unassigned" label={tr("Unassigned")} value={tr.number(t.unassignedCount)} icon={UserPlus} tone="bg-accent text-brand-teal" />
        </div>
      )}

      {t.isEmpty && !decisions.length ? (
        <>
          {tasks.rows.length || drafts.length ? <div className="mb-5 grid gap-5 lg:grid-cols-3">{taskSection("lg:col-span-2")}{messageSection}</div> : null}
          <Empty title={tr("No companies yet")} action={{ href: "/discover", label: tr("Find companies") }}>{tr("Run a search campaign or import a list. New companies appear here for you to work through.")}</Empty>
        </>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-3">
          <div className="grid min-w-0 gap-5 lg:col-span-2">
            {taskSection()}
            {t.priority.length ? (
              <Section title={tr("Highest priority")} action={<LinkPill href="/companies?sort=priority&research=done">{tr("See all")}</LinkPill>}>
                <Panel><ul className="divide-y">{t.priority.map((c) => (
                  <li key={c.id}><Link href={`/companies/${c.id}`} className={ROW}>
                    <Score value={c.overall_priority} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium"><CompanyName name={c.name} established={c.name_established} /></span>
                      <span className="block truncate text-xs text-muted-foreground">{[c.segment_name ?? tr("No segment"), c.owner_id ? tr("Yours") : tr("Unassigned")].join(" · ")}</span>
                    </span>
                    <span className="hidden shrink-0 gap-1.5 text-xs sm:flex"><span className={chip("info")}>{tr("Fit {score}", { score: c.company_fit })}</span><span className={chip("neutral")}>{tr("Intent {score}", { score: c.buying_intent })}</span></span>
                  </Link></li>
                ))}</ul></Panel>
              </Section>
            ) : null}
            <Section id="mine" title={tr("Your new companies ({count})", { count: t.mineCount })}>
              {t.mine.length ? <Queue rows={t.mine} total={t.mineCount} allHref="/companies?owner=me&stage=discovered" t={tr} /> : <Empty title={tr("Nothing waiting for you")}>{tr("Take an unassigned company to start.")}</Empty>}
            </Section>
          </div>
          <div className="grid min-w-0 gap-5">
            {messageSection}
            <Section id="decisions" title={tr("Needs a decision")}>
              {decisions.length ? (
                <Panel><ul className="divide-y">{decisions.map((d) => (
                  <li key={d.key}><Link href={d.href} className="block border-s-2 border-amber-400 px-3.5 py-2.5 transition-colors hover:bg-white"><span className="block font-medium">{d.title}</span><span className="line-clamp-2 text-xs text-muted-foreground" dir="auto">{d.detail}</span></Link></li>
                ))}</ul></Panel>
              ) : <Empty title={tr("No decisions waiting")} />}
            </Section>
            <Section id="unassigned" title={tr("Unassigned companies ({count})", { count: t.unassignedCount })}>
              {t.unassigned.length ? <Queue rows={t.unassigned} total={t.unassignedCount} allHref="/companies?owner=none&stage=discovered" t={tr} /> : <Empty title={tr("Every new company has an owner")} />}
            </Section>
          </div>
        </div>
      )}
      {t.isEmpty ? null : <p className="mt-5 text-xs text-muted-foreground">{tr("New companies are ordered by segment priority, then newest first.")}</p>}
    </>
  );
}
