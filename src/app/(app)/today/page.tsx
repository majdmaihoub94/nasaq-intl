import type { Metadata } from "next";
import Link from "next/link";
import { CompanyName, Empty, Notice, PageHeader, Panel, Section } from "@/components/app/page";
import { PROVIDER_DEFAULTS } from "@/domain/providers/defaults";
import { count, formatDate } from "@/lib/format";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { getToday } from "@/server/services/admin";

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

export default async function TodayPage() {
  const actor = await requireActor();
  const t = await getToday(actor);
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
        <Notice key={p.provider} title={`${PROVIDER_DEFAULTS[p.provider].label} is not configured`}>{p.problem} {p.provider === "tavily" ? "URL and CSV imports work without it." : "Company research waits for it."}</Notice>
      ))}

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
