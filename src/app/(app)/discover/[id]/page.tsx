import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { runCampaignAction, setCampaignStatusAction } from "@/app/actions/discovery";
import { ActionButton } from "@/components/app/action-button";
import { Empty, Facts, Notice, PageHeader, Panel, Section, Status, Table, TableWrap, Td, Th } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { EMIRATE_NAMES } from "@/domain/geography";
import { FREQUENCY_LABELS, RUN_STATUS_LABELS } from "@/domain/labels";
import { personName } from "@/lib/format";
import { requireActor } from "@/server/auth/session";
import { canEditCampaign, estimateCampaign, getCampaign, listCampaignRuns } from "@/server/services/campaigns";
import { getT, pageTitle } from "@/app/locale";

export const generateMetadata = pageTitle("Campaign");

export default async function CampaignPage({ params }: PageProps<"/discover/[id]">) {
  const actor = await requireActor();
  const t = await getT();
  const { id } = await params;
  const campaign = z.uuid().safeParse(id).success ? await getCampaign(actor, id) : null;
  if (!campaign) notFound();
  const [estimate, runs] = await Promise.all([estimateCampaign(actor, id), listCampaignRuns(actor, id)]);
  const editable = canEditCampaign(actor, campaign);
  const running = runs.find((r) => r.status === "queued" || r.status === "running");
  const problem = estimate.configurationProblem ?? estimate.providerProblem;
  const blocked = problem ? t.message(problem) : estimate.queries.length ? null : t("There are no keywords in the selected languages. Add some to the segment or the campaign.");
  const short = !blocked && estimate.available < estimate.credits;
  return (
    <>
      <PageHeader back={{ href: "/discover", label: t("Discover") }} title={campaign.name} description={<bdi>{campaign.segment_name}</bdi>}>
        {editable ? <>
          {campaign.status === "active" ? <ActionButton variant="ghost" action={setCampaignStatusAction.bind(null, id, "paused")} success={t("Campaign paused")}>{t("Pause")}</ActionButton> : null}
          {campaign.status !== "active" ? <ActionButton variant="outline" action={setCampaignStatusAction.bind(null, id, "active")} success={t("Campaign is active")}>{campaign.status === "archived" ? t("Restore") : t("Resume")}</ActionButton> : null}
          {campaign.status !== "archived" ? <ActionButton variant="ghost" action={setCampaignStatusAction.bind(null, id, "archived")} success={t("Campaign archived")}>{t("Archive")}</ActionButton> : null}
          <Button asChild variant="outline"><Link href={`/discover/${id}/edit`}>{t("Edit")}</Link></Button>
        </> : null}
      </PageHeader>
      {campaign.status !== "active" ? <Notice tone="neutral" title={campaign.status === "paused" ? t("This campaign is paused") : t("This campaign is archived")}>{campaign.status === "paused" ? t("It will not run until you resume it.") : t("It will not run until you restore it.")}</Notice> : null}
      <div className="grid gap-6 lg:grid-cols-2">
        <Section title={t("Next run")}>
          <Panel className="p-4">
            {blocked ? <Notice title={t("This campaign cannot run yet")}>{blocked}</Notice> : (
              <Facts items={[
                [t("Searches"), t("{n} of {total} possible", { n: estimate.queries.length, total: estimate.totalCombinations })],
                [t("Estimated cost"), t("{credits}, about {cost}", { credits: t.count(estimate.credits, "credit"), cost: t.usd(estimate.costUsd) })],
                [t("Budget left today"), t.count(estimate.available, "credit")],
                ...(campaign.next_run_at ? [[t("Scheduled for"), t.dateTime(campaign.next_run_at)] as [string, string]] : []),
              ]} />
            )}
            {short ? <p className="mt-3 text-warning">{estimate.available > 0 ? t("The budget left covers only part of this run. It will stop when the budget is used.") : t("No budget is left today. The run would stop before its first search.")}</p> : null}
            {estimate.queries.length ? (
              <details className="mt-3"><summary className="cursor-pointer text-primary">{t("Show the searches")}</summary>
                <ol className="mt-2 grid gap-1 text-muted-foreground">{estimate.queries.map((q) => <li key={q.query} dir="auto">{q.query}</li>)}</ol>
              </details>
            ) : null}
            <div className="mt-4">
              {running ? <Button asChild><Link href={`/discover/runs/${running.id}`}>{t("View the run in progress")}</Link></Button>
                : editable ? <ActionButton disabled={Boolean(blocked) || campaign.status !== "active" || estimate.available <= 0} action={runCampaignAction.bind(null, id, false)} onConfirmRequired={runCampaignAction.bind(null, id, true)} confirmRequiredButton={t("Run again")}>{t("Run now")}</ActionButton>
                : <p className="text-muted-foreground">{t("Only the creator, the assigned salesperson or a manager can run this campaign.")}</p>}
            </div>
          </Panel>
        </Section>
        <Section title={t("Settings")}>
          <Panel className="p-4"><Facts items={[
            [t("Emirates"), t.join(campaign.emirates.map((e) => EMIRATE_NAMES[e][t.locale]))],
            [t("Area"), t.join([campaign.district, campaign.city].filter((part): part is string => Boolean(part))) || t("Whole emirate")],
            [t("Languages"), t.join(campaign.languages.map((l) => (l === "en" ? t("English") : t("Arabic"))))],
            [t("Extra keywords"), t.join(campaign.extra_keywords) || t("None")], [t("Excluded keywords"), t.join(campaign.excluded_keywords) || t("Segment exclusions only")],
            [t("Search depth"), campaign.research_depth === "basic" ? t("Basic") : t("Advanced")], [t("Companies per run"), t("Up to {n}", { n: campaign.max_results })],
            [t("Daily budget"), t.count(campaign.daily_credit_budget, "credit")], [t("Frequency"), t(FREQUENCY_LABELS[campaign.frequency])],
            [t("Salesperson"), campaign.assignee_email ? personName(campaign.assignee_name, campaign.assignee_email) : t("Nobody")],
          ]} /></Panel>
        </Section>
      </div>
      <Section title={t("Runs")} className="mt-6">
        {runs.length ? (
          <TableWrap label={t("Runs")}><Table>
            <thead><tr><Th>{t("Started")}</Th><Th>{t("Status")}</Th><Th className="text-end">{t("New companies")}</Th><Th className="text-end">{t("To review")}</Th><Th className="text-end">{t("Credits")}</Th><Th>{t("Note")}</Th></tr></thead>
            <tbody>{runs.map((r) => (
              <tr key={r.id} className="hover:bg-accent/60">
                <Td className="whitespace-nowrap"><Link href={`/discover/runs/${r.id}`} className="font-medium hover:underline">{t.dateTime(r.created_at)}</Link></Td>
                <Td><Status value={r.status} label={t(RUN_STATUS_LABELS[r.status])} /></Td>
                <Td className="text-end tabular-nums">{t.number(r.created ?? 0)}</Td><Td className="text-end tabular-nums">{t.number(r.to_review ?? 0)}</Td><Td className="text-end tabular-nums">{t.number(r.credits ?? 0)}</Td>
                <Td className="text-muted-foreground">{r.error_message ? t.message(r.error_message) : r.trigger === "scheduled" ? t("Scheduled") : ""}</Td>
              </tr>
            ))}</tbody>
          </Table></TableWrap>
        ) : <Empty title={t("Not run yet")} />}
      </Section>
    </>
  );
}
