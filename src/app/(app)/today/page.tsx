import type { Metadata } from "next";
import Link from "next/link";
import { setTaskStatusAction } from "@/app/actions/sales";
import { ActionButton } from "@/components/app/action-button";
import { CompanyName, Empty, Notice, PageHeader, Panel, Section } from "@/components/app/page";
import { CHANNEL_LABELS } from "@/domain/labels";
import { CALLING_RULE, callingAllowed } from "@/domain/outreach";
import { PROVIDER_DEFAULTS } from "@/domain/providers/defaults";
import { count, formatDate } from "@/lib/format";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { getToday } from "@/server/services/admin";
import { listMyDrafts } from "@/server/services/outreach";
import { listMyTasks } from "@/server/services/tasks";

export const metadata: Metadata = { title: "Today" };

type Today = Awaited<ReturnType<typeof getToday>>;

function Queue({ rows, total, allHref }: { rows: Today["mine"]; total: number; allHref: string }) {
  return (
    <Panel>
      <ul className="divide-y">
        {rows.map((c) => (
          <li key={c.id}>
            <Link href={`/companies/${c.id}`} className="flex items-baseline justify-between gap-3 px-3 py-2 hover:bg-accent">
              <span className="min-w-0">
                <span className="block truncate font-medium"><CompanyName name={c.name} established={c.name_established} /></span>
                <span className="block truncate text-muted-foreground">{[c.segment_name ?? "No segment", c.canonical_domain].filter(Boolean).join(" · ")}</span>
              </span>
              <span className="shrink-0 text-muted-foreground">{formatDate(c.created_at)}</span>
            </Link>
          </li>
        ))}
      </ul>
      {total > rows.length ? <p className="border-t px-3 py-2"><Link href={allHref} className="text-primary underline underline-offset-2">See all {total.toLocaleString("en")}</Link></p> : null}
    </Panel>
  );
}

const NOT_CONFIGURED: Record<string, string> = {
  tavily: "URL and CSV imports work without it.", firecrawl: "Company research waits for it.", anthropic: "Company research and Claude drafts wait for it.",
  apollo: "Contact search uses Hunter alone, or contacts are added by hand.", hunter: "Contact search uses Apollo alone, and email checks wait for it.",
};

type Tasks = Awaited<ReturnType<typeof listMyTasks>>;

/** Due work, with a tap to call while calls are allowed. */
function MyTasks({ tasks, callingNow }: { tasks: Tasks; callingNow: boolean }) {
  return (
    <Panel>
      <ul className="divide-y">{tasks.rows.map((t) => {
        const phone = t.phone_suppressed ? null : t.contact_phone ?? t.company_phone;
        return (
          <li key={t.id} className="grid gap-1 px-3 py-2">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium" dir="auto">{t.title}</p>
                <p className="truncate text-muted-foreground">
                  {t.company_id ? <Link href={`/companies/${t.company_id}`} className="hover:underline"><CompanyName name={t.company_name ?? ""} established={t.name_established ?? false} /></Link> : null}
                  {t.contact_name ? <> · <bdi>{t.contact_name}</bdi></> : null}
                </p>
              </div>
              <span className={t.overdue ? "shrink-0 text-destructive" : "shrink-0 text-muted-foreground"}>{t.due_at ? (t.overdue ? `Overdue, ${formatDate(t.due_at)}` : t.due_today ? "Today" : formatDate(t.due_at)) : "No date"}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {phone ? (callingNow ? <a href={`tel:${phone}`} className="inline-flex h-7 items-center rounded-md border px-2.5 text-[0.8rem] hover:bg-accent max-md:h-9">Call {phone}</a> : <span className="text-muted-foreground">{CALLING_RULE}</span>) : null}
              <ActionButton size="sm" variant="outline" action={setTaskStatusAction.bind(null, t.id, "done")} success="Task done">Done</ActionButton>
            </div>
          </li>
        );
      })}</ul>
      {tasks.more ? <p className="border-t px-3 py-2 text-muted-foreground">Only the {tasks.rows.length} most urgent are shown.</p> : null}
    </Panel>
  );
}

export default async function TodayPage() {
  const actor = await requireActor();
  const [t, tasks, drafts] = await Promise.all([getToday(actor), listMyTasks(actor), listMyDrafts(actor)]);
  const callingNow = callingAllowed(new Date());
  const decisions = [
    ...t.review.map((r) => ({ key: r.run_id, href: `/discover/runs/${r.run_id}?show=needs_review`, title: `${count(r.count, "search result")} to review`, detail: `${r.campaign_name ?? "Import"}, ${formatDate(r.created_at)}` })),
    ...(t.duplicates && can(actor, "duplicates.resolve") ? [{ key: "duplicates", href: "/companies/duplicates", title: `${count(t.duplicates, "possible duplicate")} to review`, detail: "Decide whether each pair is one company" }] : []),
    ...t.failed.map((r) => ({ key: r.id, href: `/discover/runs/${r.id}`, title: r.status === "failed" ? "A run failed" : "A run stopped early", detail: `${r.campaign_name ?? "Import"}: ${r.error_message ?? "some parts could not be completed"}` })),
    ...t.failedResearch.map((r) => ({ key: r.id, href: `/companies/${r.company_id}`, title: r.status === "failed" ? "Research failed" : "Research stopped early", detail: `${r.name}: ${r.error_message ?? "some parts could not be completed"}` })),
  ];
  return (
    <>
      <PageHeader title="Today" description={new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dubai", weekday: "long", day: "numeric", month: "long" }).format(new Date())} />
      {t.worker === "offline" ? <Notice title="The background worker is not running">Searches, imports and research will wait until it starts.</Notice> : null}
      {t.worker === "unknown" ? <Notice title="The job queue cannot be reached">New searches and imports are saved and will start when it recovers.</Notice> : null}
      {t.suspended.map((p) => (
        <Notice key={p.provider} tone="bad" title={`${PROVIDER_DEFAULTS[p.provider].label} is suspended`}>{p.suspended_reason}. {can(actor, "providers.manage") ? <Link href="/settings/providers" className="underline">Open provider settings</Link> : "An administrator needs to fix this."}</Notice>
      ))}
      {t.configurationProblems.map((p) => (
        <Notice key={p.provider} title={`${PROVIDER_DEFAULTS[p.provider].label} is not configured`}>{p.problem} {NOT_CONFIGURED[p.provider] ?? ""}</Notice>
      ))}

      {tasks.rows.length || drafts.length ? (
        <div className="mb-6 grid gap-6 lg:grid-cols-2">
          <Section title={`Your tasks (${tasks.rows.length}${tasks.more ? "+" : ""})`}>
            {tasks.rows.length ? <MyTasks tasks={tasks} callingNow={callingNow} /> : <Empty title="No open tasks" />}
          </Section>
          <Section title="Your messages">
            {drafts.length ? (
              <Panel><ul className="divide-y">{drafts.map((d) => (
                <li key={d.id}><Link href={`/companies/${d.company_id}`} className="flex items-baseline justify-between gap-3 px-3 py-2 hover:bg-accent">
                  <span className="min-w-0">
                    <span className="block truncate font-medium"><CompanyName name={d.company_name} established={d.name_established} /></span>
                    <span className="block truncate text-muted-foreground">{CHANNEL_LABELS[d.channel]}{d.full_name || d.job_title ? <> to <bdi>{d.full_name ?? d.job_title}</bdi></> : null}</span>
                  </span>
                  <span className={d.error_message ? "shrink-0 text-destructive" : "shrink-0 text-muted-foreground"}>{d.writing ? "Being written" : d.error_message ? "Not written" : d.status === "approved" ? "Approved, not sent" : "To approve"}</span>
                </Link></li>
              ))}</ul></Panel>
            ) : <Empty title="No messages waiting" />}
          </Section>
        </div>
      ) : null}

      {t.isEmpty && !decisions.length ? (
        <Empty title="No companies yet" action={{ href: "/discover", label: "Find companies" }}>Run a search campaign or import a list. New companies appear here for you to work through.</Empty>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          {t.priority.length ? (
            <Section title="Highest priority" className="lg:col-start-1" action={<Link href="/companies?sort=priority&research=done" className="text-primary underline underline-offset-2">See all</Link>}>
              <Panel><ul className="divide-y">{t.priority.map((c) => (
                <li key={c.id}><Link href={`/companies/${c.id}`} className="flex items-baseline justify-between gap-3 px-3 py-2 hover:bg-accent">
                  <span className="min-w-0">
                    <span className="block truncate font-medium"><CompanyName name={c.name} established={c.name_established} /></span>
                    <span className="block truncate text-muted-foreground">{[c.segment_name ?? "No segment", c.owner_id ? "Yours" : "Unassigned"].join(" · ")}</span>
                  </span>
                  <span className="shrink-0 text-right tabular-nums"><span className="block font-medium">{Math.round(c.overall_priority)}</span><span className="block text-muted-foreground">Fit {c.company_fit}, intent {c.buying_intent}</span></span>
                </Link></li>
              ))}</ul></Panel>
            </Section>
          ) : null}
          <Section title={`Your new companies (${t.mineCount.toLocaleString("en")})`} className="lg:col-start-1">
            {t.mine.length ? <Queue rows={t.mine} total={t.mineCount} allHref="/companies?owner=me&stage=discovered" /> : <Empty title="Nothing waiting for you">Take an unassigned company to start.</Empty>}
          </Section>
          <Section title="Needs a decision" className="lg:col-start-2 lg:row-start-1">
            {decisions.length ? (
              <Panel><ul className="divide-y">{decisions.map((d) => (
                <li key={d.key}><Link href={d.href} className="block px-3 py-2 hover:bg-accent"><span className="block font-medium">{d.title}</span><span className="line-clamp-2 text-muted-foreground">{d.detail}</span></Link></li>
              ))}</ul></Panel>
            ) : <Empty title="No decisions waiting" />}
          </Section>
          <Section title={`Unassigned companies (${t.unassignedCount.toLocaleString("en")})`}>
            {t.unassigned.length ? <Queue rows={t.unassigned} total={t.unassignedCount} allHref="/companies?owner=none&stage=discovered" /> : <Empty title="Every new company has an owner" />}
          </Section>
        </div>
      )}
      {t.isEmpty ? null : <p className="mt-4 text-muted-foreground">New companies are ordered by segment priority, then newest first.</p>}
    </>
  );
}
