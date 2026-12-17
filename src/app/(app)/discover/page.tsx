import Link from "next/link";
import { Empty, Notice, PageHeader, Section, Status, Table, TableWrap, Td, Th } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { EMIRATE_NAMES } from "@/domain/geography";
import { FREQUENCY_LABELS, ORIGIN_LABELS, RUN_STATUS_LABELS } from "@/domain/labels";
import { personName } from "@/lib/format";
import { requireActor } from "@/server/auth/session";
import { listProviderStatus } from "@/server/services/admin";
import { listCampaignRuns, listCampaigns } from "@/server/services/campaigns";
import { getT, pageTitle } from "@/app/locale";

export const generateMetadata = pageTitle("Discover");

export default async function DiscoverPage({ searchParams }: PageProps<"/discover">) {
  const actor = await requireActor();
  const t = await getT();
  const archived = (await searchParams).archived === "1";
  const [campaigns, runs, providers] = await Promise.all([listCampaigns(actor, archived), listCampaignRuns(actor, null, 10), listProviderStatus(actor)]);
  return (
    <>
      <PageHeader title={t("Discover")} description={t("Search for companies, or bring in a list you already have.")}>
        <Button asChild variant="outline"><Link href="/discover/import">{t("Import")}</Link></Button>
        <Button asChild><Link href="/discover/new">{t("New campaign")}</Link></Button>
      </PageHeader>
      {providers.filter((p) => p.configurationProblem).map((p) => <Notice key={p.id} title={t("Search is not configured")}>{t.message(p.configurationProblem!)} {t("You can create campaigns now and run them later. Imports work without it.")}</Notice>)}
      <div className="grid gap-6">
        <Section title={t("Campaigns")} action={<Link href={archived ? "/discover" : "/discover?archived=1"} className="text-muted-foreground hover:text-foreground hover:underline">{archived ? t("Hide archived") : t("Show archived")}</Link>}>
          {campaigns.length ? (
            <TableWrap label={t("Campaigns")}><Table>
              <thead><tr><Th>{t("Campaign")}</Th><Th>{t("Area")}</Th><Th>{t("Schedule")}</Th><Th>{t("Salesperson")}</Th><Th className="text-end">{t("Companies found")}</Th><Th className="text-end">{t("To review")}</Th><Th>{t("Last run")}</Th></tr></thead>
              <tbody>{campaigns.map((c) => (
                <tr key={c.id} className="hover:bg-accent/60">
                  <Td className="min-w-48"><Link href={`/discover/${c.id}`} className="font-medium hover:underline"><bdi>{c.name}</bdi></Link><span className="block text-muted-foreground"><bdi>{c.segment_name}</bdi></span></Td>
                  <Td className="min-w-36">{t.join(c.emirates.map((e) => EMIRATE_NAMES[e][t.locale]))}</Td>
                  <Td>{c.status === "active" ? t(FREQUENCY_LABELS[c.frequency]) : <Status value={c.status} label={c.status === "paused" ? t("Paused") : t("Archived")} />}</Td>
                  <Td>{c.assignee_email ? <bdi>{personName(c.assignee_name, c.assignee_email)}</bdi> : <span className="text-muted-foreground">{t("None")}</span>}</Td>
                  <Td className="text-end tabular-nums">{t.number(c.companies_found ?? 0)}</Td>
                  <Td className="text-end tabular-nums">{t.number(c.to_review ?? 0)}</Td>
                  <Td>{c.last_status ? <Status value={c.last_status} label={t(RUN_STATUS_LABELS[c.last_status])} /> : <span className="text-muted-foreground">{t("Never run")}</span>}</Td>
                </tr>
              ))}</tbody>
            </Table></TableWrap>
          ) : <Empty title={t("No campaigns yet")} action={{ href: "/discover/new", label: t("New campaign") }}>{t("A campaign searches the web for one type of company in the emirates you choose.")}</Empty>}
        </Section>
        {runs.length ? (
          <Section title={t("Recent runs")}>
            <TableWrap label={t("Recent runs")}><Table>
              <thead><tr><Th>{t("Run")}</Th><Th>{t("Status")}</Th><Th className="text-end">{t("New companies")}</Th><Th className="text-end">{t("To review")}</Th><Th className="text-end">{t("Credits")}</Th><Th>{t("Started")}</Th></tr></thead>
              <tbody>{runs.map((r) => (
                <tr key={r.id} className="hover:bg-accent/60">
                  <Td className="min-w-48"><Link href={`/discover/runs/${r.id}`} className="font-medium hover:underline"><bdi>{r.campaign_name ?? (r.kind === "campaign" ? t("Campaign") : t(ORIGIN_LABELS[r.kind]))}</bdi></Link>{r.source_note ? <span className="block max-w-72 truncate text-muted-foreground"><bdi>{r.source_note}</bdi></span> : null}</Td>
                  <Td><Status value={r.status} label={t(RUN_STATUS_LABELS[r.status])} /></Td>
                  <Td className="text-end tabular-nums">{t.number(r.created ?? 0)}</Td><Td className="text-end tabular-nums">{t.number(r.to_review ?? 0)}</Td>
                  <Td className="text-end tabular-nums">{r.kind === "campaign" ? t.number(r.credits ?? 0) : t("None")}</Td>
                  <Td className="whitespace-nowrap text-muted-foreground">{t.dateTime(r.created_at)}</Td>
                </tr>
              ))}</tbody>
            </Table></TableWrap>
          </Section>
        ) : null}
      </div>
    </>
  );
}
