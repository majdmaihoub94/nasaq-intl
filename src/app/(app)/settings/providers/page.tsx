import type { Metadata } from "next";
import Link from "next/link";
import { resumeProviderAction } from "@/app/actions/settings";
import { ActionButton } from "@/components/app/action-button";
import { Empty, Facts, Notice, PageHeader, Panel, Section, Status, Table, TableWrap, Td, Th } from "@/components/app/page";
import { PROVIDER_DEFAULTS } from "@/domain/providers/defaults";
import { count, formatDateTime, formatNumber, formatUsd } from "@/lib/format";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { listProviderStatus, listUsage } from "@/server/services/admin";
import { ProviderForm } from "./provider-form";

export const metadata: Metadata = { title: "Providers and budgets" };

const USAGE = { reserved: "In progress", settled: "Counted", released: "Not charged" } as const;

export default async function ProvidersPage() {
  const actor = await requireActor();
  const [providers, usage] = await Promise.all([listProviderStatus(actor), listUsage(actor)]);
  const manage = can(actor, "providers.manage");
  return (
    <>
      <PageHeader title="Providers and budgets" description="Work stops when a budget is reached. Days and months follow UAE time." />
      {providers.map((p) => {
        const info = PROVIDER_DEFAULTS[p.id];
        const c = p.config;
        return (
          <Section key={p.id} className="mb-6" title={`${info.label}, ${info.description.toLowerCase()}`}>
            {p.configurationProblem ? <Notice title="Not configured">{p.configurationProblem} Keys are kept on the server and are never shown here.</Notice> : null}
            {c?.suspended_at ? (
              <Notice tone="bad" title="Suspended after an error">
                <p>{c.suspended_reason}, {formatDateTime(c.suspended_at)}. Fix the cause before resuming.</p>
                {manage ? <ActionButton size="sm" className="mt-2" action={resumeProviderAction.bind(null, p.id)} success="Provider resumed">Resume</ActionButton> : null}
              </Notice>
            ) : null}
            <div className="grid gap-4 lg:grid-cols-2">
              <Panel className="p-4"><Facts items={[
                ["Status", <Status key="s" value={p.configurationProblem || !c?.enabled ? "paused" : c.suspended_at ? "failed" : "active"} label={p.configurationProblem ? "Not configured" : !c?.enabled ? "Off" : c.suspended_at ? "Suspended" : "Ready"} />],
                ["Used today", c ? `${formatNumber(p.spend.today)} of ${count(c.daily_credit_budget, info.unit)}` : null],
                ["Used this month", c ? `${formatNumber(p.spend.month)} of ${count(c.monthly_credit_budget, info.unit)}, about ${formatUsd(p.spend.month * c.unit_cost_usd)}` : null],
                ["Request limit", c ? `${formatNumber(c.requests_per_minute)} a minute` : null],
              ]} /></Panel>
              {manage ? <Panel className="p-4"><ProviderForm id={p.id} unit={info.unit} values={{
                enabled: c?.enabled ?? true, daily: c?.daily_credit_budget ?? info.dailyCreditBudget, monthly: c?.monthly_credit_budget ?? info.monthlyCreditBudget,
                unit: c?.unit_cost_usd ?? info.unitCostUsd, rate: c?.requests_per_minute ?? info.requestsPerMinute,
              }} /></Panel> : null}
            </div>
          </Section>
        );
      })}
      <Section title="Recent requests" className="mt-6">
        {usage.length ? (
          <TableWrap label="Recent requests"><Table>
            <thead><tr><Th>Time</Th><Th>Request</Th><Th>For</Th><Th className="text-right">Estimated</Th><Th className="text-right">Reported</Th><Th>Outcome</Th></tr></thead>
            <tbody>{usage.map((u) => (
              <tr key={u.id}>
                <Td className="whitespace-nowrap">{formatDateTime(u.created_at)}</Td><Td>{PROVIDER_DEFAULTS[u.provider].label} {u.operation.replace(":", ", ")}</Td>
                <Td>{u.run_id ? <Link href={`/discover/runs/${u.run_id}`} className="hover:underline"><bdi>{u.campaign_name ?? "Run"}</bdi></Link> : u.research_company_id ? <Link href={`/companies/${u.research_company_id}`} className="hover:underline"><bdi>{u.research_company}</bdi></Link> : <bdi>{u.campaign_name}</bdi>}</Td>
                <Td className="text-right tabular-nums">{u.estimated_credits}</Td><Td className="text-right tabular-nums">{u.actual_credits ?? <span className="text-muted-foreground">Not reported</span>}{u.input_tokens !== null ? <span className="block whitespace-nowrap text-muted-foreground">{formatNumber(u.input_tokens)} in, {formatNumber(u.output_tokens ?? 0)} out</span> : null}</Td>
                <Td>{USAGE[u.status]}{u.error_code ? <span className="block text-destructive">{u.error_code.replace("_", " ")}{u.http_status ? ` (${u.http_status})` : ""}</span> : null}</Td>
              </tr>
            ))}</tbody>
          </Table></TableWrap>
        ) : <Empty title="No requests yet" />}
      </Section>
    </>
  );
}
