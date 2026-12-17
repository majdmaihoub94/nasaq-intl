import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { runCampaignAction, setCampaignStatusAction } from "@/app/actions/discovery";
import { ActionButton } from "@/components/app/action-button";
import { Empty, Facts, Notice, PageHeader, Panel, Section, Status, Table, TableWrap, Td, Th } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { EMIRATE_NAMES } from "@/domain/geography";
import { FREQUENCY_LABELS, RUN_STATUS_LABELS } from "@/domain/labels";
import { count, formatDateTime, formatNumber, formatUsd, personName } from "@/lib/format";
import { requireActor } from "@/server/auth/session";
import { canEditCampaign, estimateCampaign, getCampaign, listCampaignRuns } from "@/server/services/campaigns";

export const metadata: Metadata = { title: "Campaign" };

export default async function CampaignPage({ params }: PageProps<"/discover/[id]">) {
  const actor = await requireActor();
  const { id } = await params;
  const campaign = z.uuid().safeParse(id).success ? await getCampaign(actor, id) : null;
  if (!campaign) notFound();
  const [estimate, runs] = await Promise.all([estimateCampaign(actor, id), listCampaignRuns(actor, id)]);
  const editable = canEditCampaign(actor, campaign);
  const running = runs.find((r) => r.status === "queued" || r.status === "running");
  const blocked = estimate.configurationProblem ?? estimate.providerProblem ?? (estimate.queries.length ? null : "There are no keywords in the selected languages. Add some to the segment or the campaign.");
  const short = !blocked && estimate.available < estimate.credits;
  return (
    <>
      <PageHeader back={{ href: "/discover", label: "Discover" }} title={campaign.name} description={campaign.segment_name}>
        {editable ? <>
          {campaign.status === "active" ? <ActionButton variant="ghost" action={setCampaignStatusAction.bind(null, id, "paused")} success="Campaign paused">Pause</ActionButton> : null}
          {campaign.status !== "active" ? <ActionButton variant="outline" action={setCampaignStatusAction.bind(null, id, "active")} success="Campaign is active">{campaign.status === "archived" ? "Restore" : "Resume"}</ActionButton> : null}
          {campaign.status !== "archived" ? <ActionButton variant="ghost" action={setCampaignStatusAction.bind(null, id, "archived")} success="Campaign archived">Archive</ActionButton> : null}
          <Button asChild variant="outline"><Link href={`/discover/${id}/edit`}>Edit</Link></Button>
        </> : null}
      </PageHeader>
      {campaign.status !== "active" ? <Notice tone="neutral" title={campaign.status === "paused" ? "This campaign is paused" : "This campaign is archived"}>It will not run until you {campaign.status === "paused" ? "resume" : "restore"} it.</Notice> : null}
      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Next run">
          <Panel className="p-4">
            {blocked ? <Notice title="This campaign cannot run yet">{blocked}</Notice> : (
              <Facts items={[
                ["Searches", `${formatNumber(estimate.queries.length)} of ${formatNumber(estimate.totalCombinations)} possible`],
                ["Estimated cost", `${count(estimate.credits, "credit")}, about ${formatUsd(estimate.costUsd)}`],
                ["Budget left today", count(estimate.available, "credit")],
                ...(campaign.next_run_at ? [["Scheduled for", formatDateTime(campaign.next_run_at)] as [string, string]] : []),
              ]} />
            )}
            {short ? <p className="mt-3 text-warning">{estimate.available > 0 ? "The budget left covers only part of this run. It will stop when the budget is used." : "No budget is left today. The run would stop before its first search."}</p> : null}
            {estimate.queries.length ? (
              <details className="mt-3"><summary className="cursor-pointer text-primary">Show the searches</summary>
                <ol className="mt-2 grid gap-1 text-muted-foreground">{estimate.queries.map((q) => <li key={q.query} dir="auto">{q.query}</li>)}</ol>
              </details>
            ) : null}
            <div className="mt-4">
              {running ? <Button asChild><Link href={`/discover/runs/${running.id}`}>View the run in progress</Link></Button>
                : editable ? <ActionButton disabled={Boolean(blocked) || campaign.status !== "active" || estimate.available <= 0} action={runCampaignAction.bind(null, id, false)} onConfirmRequired={runCampaignAction.bind(null, id, true)} confirmRequiredButton="Run again">Run now</ActionButton>
                : <p className="text-muted-foreground">Only the creator, the assigned salesperson or a manager can run this campaign.</p>}
            </div>
          </Panel>
        </Section>
        <Section title="Settings">
          <Panel className="p-4"><Facts items={[
            ["Emirates", campaign.emirates.map((e) => EMIRATE_NAMES[e].en).join(", ")],
            ["Area", [campaign.district, campaign.city].filter(Boolean).join(", ") || "Whole emirate"],
            ["Languages", campaign.languages.map((l) => (l === "en" ? "English" : "Arabic")).join(", ")],
            ["Extra keywords", campaign.extra_keywords.join(", ") || "None"], ["Excluded keywords", campaign.excluded_keywords.join(", ") || "Segment exclusions only"],
            ["Search depth", campaign.research_depth === "basic" ? "Basic" : "Advanced"], ["Companies per run", `Up to ${formatNumber(campaign.max_results)}`],
            ["Daily budget", count(campaign.daily_credit_budget, "credit")], ["Frequency", FREQUENCY_LABELS[campaign.frequency]],
            ["Salesperson", campaign.assignee_email ? personName(campaign.assignee_name, campaign.assignee_email) : "Nobody"],
          ]} /></Panel>
        </Section>
      </div>
      <Section title="Runs" className="mt-6">
        {runs.length ? (
          <TableWrap label="Runs"><Table>
            <thead><tr><Th>Started</Th><Th>Status</Th><Th className="text-right">New companies</Th><Th className="text-right">To review</Th><Th className="text-right">Credits</Th><Th>Note</Th></tr></thead>
            <tbody>{runs.map((r) => (
              <tr key={r.id} className="hover:bg-accent/60">
                <Td className="whitespace-nowrap"><Link href={`/discover/runs/${r.id}`} className="font-medium hover:underline">{formatDateTime(r.created_at)}</Link></Td>
                <Td><Status value={r.status} label={RUN_STATUS_LABELS[r.status]} /></Td>
                <Td className="text-right tabular-nums">{formatNumber(r.created ?? 0)}</Td><Td className="text-right tabular-nums">{formatNumber(r.to_review ?? 0)}</Td><Td className="text-right tabular-nums">{formatNumber(r.credits ?? 0)}</Td>
                <Td className="text-muted-foreground">{r.error_message ?? (r.trigger === "scheduled" ? "Scheduled" : "")}</Td>
              </tr>
            ))}</tbody>
          </Table></TableWrap>
        ) : <Empty title="Not run yet" />}
      </Section>
    </>
  );
}
