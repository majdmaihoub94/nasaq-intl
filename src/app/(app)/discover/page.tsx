import type { Metadata } from "next";
import Link from "next/link";
import { Empty, Notice, PageHeader, Section, Status, Table, TableWrap, Td, Th } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { EMIRATE_NAMES } from "@/domain/geography";
import { FREQUENCY_LABELS, ORIGIN_LABELS, RUN_STATUS_LABELS } from "@/domain/labels";
import { formatDateTime, formatNumber, personName } from "@/lib/format";
import { requireActor } from "@/server/auth/session";
import { listProviderStatus } from "@/server/services/admin";
import { listCampaignRuns, listCampaigns } from "@/server/services/campaigns";

export const metadata: Metadata = { title: "Discover" };

export default async function DiscoverPage({ searchParams }: PageProps<"/discover">) {
  const actor = await requireActor();
  const archived = (await searchParams).archived === "1";
  const [campaigns, runs, providers] = await Promise.all([listCampaigns(actor, archived), listCampaignRuns(actor, null, 10), listProviderStatus(actor)]);
  return (
    <>
      <PageHeader title="Discover" description="Search for companies, or bring in a list you already have.">
        <Button asChild variant="outline"><Link href="/discover/import">Import</Link></Button>
        <Button asChild><Link href="/discover/new">New campaign</Link></Button>
      </PageHeader>
      {providers.filter((p) => p.configurationProblem).map((p) => <Notice key={p.id} title="Search is not configured">{p.configurationProblem} You can create campaigns now and run them later. Imports work without it.</Notice>)}
      <div className="grid gap-6">
        <Section title="Campaigns" action={<Link href={archived ? "/discover" : "/discover?archived=1"} className="text-muted-foreground hover:text-foreground hover:underline">{archived ? "Hide archived" : "Show archived"}</Link>}>
          {campaigns.length ? (
            <TableWrap label="Campaigns"><Table>
              <thead><tr><Th>Campaign</Th><Th>Area</Th><Th>Schedule</Th><Th>Salesperson</Th><Th className="text-right">Companies found</Th><Th className="text-right">To review</Th><Th>Last run</Th></tr></thead>
              <tbody>{campaigns.map((c) => (
                <tr key={c.id} className="hover:bg-accent/60">
                  <Td className="min-w-48"><Link href={`/discover/${c.id}`} className="font-medium hover:underline"><bdi>{c.name}</bdi></Link><span className="block text-muted-foreground">{c.segment_name}</span></Td>
                  <Td className="min-w-36">{c.emirates.map((e) => EMIRATE_NAMES[e].en).join(", ")}</Td>
                  <Td>{c.status === "active" ? FREQUENCY_LABELS[c.frequency] : <Status value={c.status} label={c.status === "paused" ? "Paused" : "Archived"} />}</Td>
                  <Td>{c.assignee_email ? <bdi>{personName(c.assignee_name, c.assignee_email)}</bdi> : <span className="text-muted-foreground">None</span>}</Td>
                  <Td className="text-right tabular-nums">{formatNumber(c.companies_found ?? 0)}</Td>
                  <Td className="text-right tabular-nums">{formatNumber(c.to_review ?? 0)}</Td>
                  <Td>{c.last_status ? <Status value={c.last_status} label={RUN_STATUS_LABELS[c.last_status]} /> : <span className="text-muted-foreground">Never run</span>}</Td>
                </tr>
              ))}</tbody>
            </Table></TableWrap>
          ) : <Empty title="No campaigns yet" action={{ href: "/discover/new", label: "New campaign" }}>A campaign searches the web for one type of company in the emirates you choose.</Empty>}
        </Section>
        {runs.length ? (
          <Section title="Recent runs">
            <TableWrap label="Recent runs"><Table>
              <thead><tr><Th>Run</Th><Th>Status</Th><Th className="text-right">New companies</Th><Th className="text-right">To review</Th><Th className="text-right">Credits</Th><Th>Started</Th></tr></thead>
              <tbody>{runs.map((r) => (
                <tr key={r.id} className="hover:bg-accent/60">
                  <Td className="min-w-48"><Link href={`/discover/runs/${r.id}`} className="font-medium hover:underline"><bdi>{r.campaign_name ?? (r.kind === "campaign" ? "Campaign" : ORIGIN_LABELS[r.kind])}</bdi></Link>{r.source_note ? <span className="block max-w-72 truncate text-muted-foreground"><bdi>{r.source_note}</bdi></span> : null}</Td>
                  <Td><Status value={r.status} label={RUN_STATUS_LABELS[r.status]} /></Td>
                  <Td className="text-right tabular-nums">{formatNumber(r.created ?? 0)}</Td><Td className="text-right tabular-nums">{formatNumber(r.to_review ?? 0)}</Td>
                  <Td className="text-right tabular-nums">{r.kind === "campaign" ? formatNumber(r.credits ?? 0) : "None"}</Td>
                  <Td className="whitespace-nowrap text-muted-foreground">{formatDateTime(r.created_at)}</Td>
                </tr>
              ))}</tbody>
            </Table></TableWrap>
          </Section>
        ) : null}
      </div>
    </>
  );
}
