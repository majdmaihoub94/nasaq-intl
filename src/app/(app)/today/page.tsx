import type { Metadata } from "next";
import { Building2, CalendarClock, ListChecks, Mail, Phone, Scale, TriangleAlert, UserPlus } from "lucide-react";
import Link from "next/link";
import { setTaskStatusAction } from "@/app/actions/sales";
import { ActionButton } from "@/components/app/action-button";
import { CompanyName, Empty, LinkPill, Notice, PageHeader, Panel, Section } from "@/components/app/page";
import { cn } from "cn";
import { getLocale } from "@/app/locale";
import { callingAllowed } from "@/domain/outreach";
import { PROVIDER_DEFAULTS } from "@/domain/providers/defaults";
import { dateIn, dictionary, type Dictionary, type Locale } from "@/lib/i18n";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { getToday } from "@/server/services/admin";
import { listMyDrafts } from "@/server/services/outreach";
import { listMyTasks } from "@/server/services/tasks";

export const generateMetadata = async (): Promise<Metadata> => ({ title: dictionary(await getLocale()).today.title });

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

function Queue({ rows, total, allHref, tr, locale }: { rows: Today["mine"]; total: number; allHref: string; tr: Dictionary; locale: Locale }) {
  return (
    <Panel>
      <ul className="divide-y">
        {rows.map((c) => (
          <li key={c.id}>
            <Link href={`/companies/${c.id}`} className={ROW}>
              <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent text-brand-teal"><Building2 className="size-4" /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium"><CompanyName name={c.name} established={c.name_established} note={tr.nameNotEstablished} /></span>
                <span className="block truncate text-xs text-muted-foreground">{[c.segment_name ?? tr.today.noSegment, c.canonical_domain].filter(Boolean).join(" · ")}</span>
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">{dateIn(locale, c.created_at)}</span>
            </Link>
          </li>
        ))}
      </ul>
      {total > rows.length ? <p className="border-t px-3.5 py-2.5"><LinkPill href={allHref}>{tr.today.seeAllCount(total)}</LinkPill></p> : null}
    </Panel>
  );
}

type Tasks = Awaited<ReturnType<typeof listMyTasks>>;

/** Due work, with a tap to call while calls are allowed. */
function MyTasks({ tasks, callingNow, tr, locale }: { tasks: Tasks; callingNow: boolean; tr: Dictionary; locale: Locale }) {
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
                  {t.company_id ? <Link href={`/companies/${t.company_id}`} className="hover:underline"><CompanyName name={t.company_name ?? ""} established={t.name_established ?? false} note={tr.nameNotEstablished} /></Link> : null}
                  {t.contact_name ? <> · <bdi>{t.contact_name}</bdi></> : null}
                </p>
              </div>
              <span className={chip(t.overdue ? "bad" : t.due_today ? "warn" : "neutral")}>{t.due_at ? (t.overdue ? tr.today.overdue(dateIn(locale, t.due_at)) : t.due_today ? tr.today.dueToday : dateIn(locale, t.due_at)) : tr.today.noDate}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {phone ? (callingNow ? <a href={`tel:${phone}`} className="inline-flex h-8 items-center gap-1.5 rounded-[10px] bg-emerald-50 px-3 text-[0.8rem] font-medium text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100 max-md:h-9"><Phone aria-hidden className="size-3.5" /><span>{tr.today.call("")}<bdi dir="ltr">{phone}</bdi></span></a> : <span className="text-xs text-muted-foreground">{tr.today.callingRule}</span>) : null}
              <ActionButton size="sm" variant="outline" action={setTaskStatusAction.bind(null, t.id, "done")} success={tr.today.taskDone}>{tr.today.done}</ActionButton>
            </div>
          </li>
        );
      })}</ul>
      {tasks.more ? <p className="border-t px-3.5 py-2.5 text-xs text-muted-foreground">{tr.today.onlyUrgent(tasks.rows.length)}</p> : null}
    </Panel>
  );
}

export default async function TodayPage() {
  const actor = await requireActor();
  const [t, tasks, drafts, locale] = await Promise.all([getToday(actor), listMyTasks(actor), listMyDrafts(actor), getLocale()]);
  const tr = dictionary(locale);
  const w = tr.today;
  const callingNow = callingAllowed(new Date());
  const decisions = [
    ...t.review.map((r) => ({ key: r.run_id, href: `/discover/runs/${r.run_id}?show=needs_review`, title: w.review(r.count), detail: `${r.campaign_name ?? w.importRun}, ${dateIn(locale, r.created_at)}` })),
    ...(t.duplicates && can(actor, "duplicates.resolve") ? [{ key: "duplicates", href: "/companies/duplicates", title: w.duplicates(t.duplicates), detail: w.duplicatesDetail }] : []),
    ...t.failed.map((r) => ({ key: r.id, href: `/discover/runs/${r.id}`, title: r.status === "failed" ? w.runFailed : w.runStopped, detail: `${r.campaign_name ?? w.importRun}: ${r.error_message ?? w.incomplete}` })),
    ...t.failedResearch.map((r) => ({ key: r.id, href: `/companies/${r.company_id}`, title: r.status === "failed" ? w.researchFailed : w.researchStopped, detail: `${r.name}: ${r.error_message ?? w.incomplete}` })),
  ];
  const taskSection = (className?: string) => (
    <Section id="tasks" className={className} title={w.tasks(`${tasks.rows.length}${tasks.more ? "+" : ""}`)}>
      {tasks.rows.length ? <MyTasks tasks={tasks} callingNow={callingNow} tr={tr} locale={locale} /> : <Empty title={w.noTasks} />}
    </Section>
  );
  const messageSection = (
    <Section id="messages" title={w.messages}>
      {drafts.length ? (
        <Panel><ul className="divide-y">{drafts.map((d) => (
          <li key={d.id}><Link href={`/companies/${d.company_id}`} className={ROW}>
            <span className="min-w-0">
              <span className="block truncate font-medium"><CompanyName name={d.company_name} established={d.name_established} note={tr.nameNotEstablished} /></span>
              <span className="block truncate text-xs text-muted-foreground">{tr.channels[d.channel]}{d.full_name || d.job_title ? <> {w.to} <bdi>{d.full_name ?? d.job_title}</bdi></> : null}</span>
            </span>
            <span className={chip(d.error_message ? "bad" : d.writing ? "info" : d.status === "approved" ? "neutral" : "warn")}>{d.writing ? w.writing : d.error_message ? w.notWritten : d.status === "approved" ? w.approved : w.toApprove}</span>
          </Link></li>
        ))}</ul></Panel>
      ) : <Empty title={w.noMessages} />}
    </Section>
  );
  return (
    <>
      <PageHeader title={w.title} description={dateIn(locale, new Date(), { weekday: "long", day: "numeric", month: "long" })} />
      {t.worker === "offline" ? <Notice title={w.workerOffline}>{w.workerOfflineDetail}</Notice> : null}
      {t.worker === "unknown" ? <Notice title={w.queueDown}>{w.queueDownDetail}</Notice> : null}
      {t.suspended.map((p) => (
        <Notice key={p.provider} tone="bad" title={w.suspended(PROVIDER_DEFAULTS[p.provider].label)}><span dir="auto">{p.suspended_reason}.</span> {can(actor, "providers.manage") ? <Link href="/settings/providers" className="underline">{w.openProviders}</Link> : w.adminNeeded}</Notice>
      ))}
      {t.configurationProblems.length ? (
        <details className="group mb-4 rounded-2xl border border-amber-200 bg-amber-50/70">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-3.5 py-2.5 font-medium [&::-webkit-details-marker]:hidden">
            <TriangleAlert aria-hidden className="size-4 text-amber-600" />
            {t.configurationProblems.length === 1 ? w.notConfigured(PROVIDER_DEFAULTS[t.configurationProblems[0]!.provider].label) : w.manyNotConfigured(t.configurationProblems.length)}
            <span className="ms-auto text-xs font-normal text-muted-foreground group-open:hidden">{w.show}</span>
          </summary>
          <ul className="grid gap-2 border-t border-amber-200 px-3.5 py-3">{t.configurationProblems.map((p) => (
            <li key={p.provider}><span className="font-medium">{PROVIDER_DEFAULTS[p.provider].label}:</span> <span className="text-muted-foreground"><span dir="ltr">{p.problem}</span> {w.notConfiguredHint[p.provider] ?? ""}</span></li>
          ))}</ul>
        </details>
      ) : null}

      {t.isEmpty && !decisions.length ? null : (
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <Stat href="#tasks" label={w.stats.tasks} value={`${tasks.rows.length}${tasks.more ? "+" : ""}`} icon={ListChecks} tone="bg-sky-50 text-sky-700" />
          <Stat href="#messages" label={w.stats.messages} value={String(drafts.length)} icon={Mail} tone="bg-violet-50 text-violet-700" />
          <Stat href="#decisions" label={w.stats.decisions} value={String(decisions.length)} icon={Scale} tone={decisions.length ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600"} />
          <Stat href="#mine" label={w.stats.mine} value={t.mineCount.toLocaleString("en")} icon={CalendarClock} tone="bg-emerald-50 text-emerald-700" />
          <Stat href="#unassigned" label={w.stats.unassigned} value={t.unassignedCount.toLocaleString("en")} icon={UserPlus} tone="bg-accent text-brand-teal" />
        </div>
      )}

      {t.isEmpty && !decisions.length ? (
        <>
          {tasks.rows.length || drafts.length ? <div className="mb-5 grid gap-5 lg:grid-cols-3">{taskSection("lg:col-span-2")}{messageSection}</div> : null}
          <Empty title={w.empty} action={{ href: "/discover", label: w.find }}>{w.emptyHint}</Empty>
        </>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-3">
          <div className="grid min-w-0 gap-5 lg:col-span-2">
            {taskSection()}
            {t.priority.length ? (
              <Section title={w.priority} action={<LinkPill href="/companies?sort=priority&research=done">{w.seeAll}</LinkPill>}>
                <Panel><ul className="divide-y">{t.priority.map((c) => (
                  <li key={c.id}><Link href={`/companies/${c.id}`} className={ROW}>
                    <Score value={c.overall_priority} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium"><CompanyName name={c.name} established={c.name_established} note={tr.nameNotEstablished} /></span>
                      <span className="block truncate text-xs text-muted-foreground">{[c.segment_name ?? w.noSegment, c.owner_id ? w.yours : w.unassignedOne].join(" · ")}</span>
                    </span>
                    <span className="hidden shrink-0 gap-1.5 text-xs sm:flex"><span className={chip("info")}>{w.fit(c.company_fit)}</span><span className={chip("neutral")}>{w.intent(c.buying_intent)}</span></span>
                  </Link></li>
                ))}</ul></Panel>
              </Section>
            ) : null}
            <Section id="mine" title={w.mine(t.mineCount)}>
              {t.mine.length ? <Queue rows={t.mine} total={t.mineCount} allHref="/companies?owner=me&stage=discovered" tr={tr} locale={locale} /> : <Empty title={w.noMine}>{w.noMineHint}</Empty>}
            </Section>
          </div>
          <div className="grid min-w-0 gap-5">
            {messageSection}
            <Section id="decisions" title={w.decisions}>
              {decisions.length ? (
                <Panel><ul className="divide-y">{decisions.map((d) => (
                  <li key={d.key}><Link href={d.href} className="block border-s-2 border-amber-400 px-3.5 py-2.5 transition-colors hover:bg-white"><span className="block font-medium">{d.title}</span><span className="line-clamp-2 text-xs text-muted-foreground" dir="auto">{d.detail}</span></Link></li>
                ))}</ul></Panel>
              ) : <Empty title={w.noDecisions} />}
            </Section>
            <Section id="unassigned" title={w.unassigned(t.unassignedCount)}>
              {t.unassigned.length ? <Queue rows={t.unassigned} total={t.unassignedCount} allHref="/companies?owner=none&stage=discovered" tr={tr} locale={locale} /> : <Empty title={w.noUnassigned} />}
            </Section>
          </div>
        </div>
      )}
      {t.isEmpty ? null : <p className="mt-5 text-xs text-muted-foreground">{w.order}</p>}
    </>
  );
}
