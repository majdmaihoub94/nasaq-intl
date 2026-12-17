import Link from "next/link";
import { resumeProviderAction } from "@/app/actions/settings";
import { ActionButton } from "@/components/app/action-button";
import { Empty, Facts, Notice, PageHeader, Panel, Section, Status, Table, TableWrap, Td, Th } from "@/components/app/page";
import { PROVIDER_DEFAULTS } from "@/domain/providers/defaults";

import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { listProviderStatus, listUsage } from "@/server/services/admin";
import { ProviderForm } from "./provider-form";
import { getT, pageTitle } from "@/app/locale";

export const generateMetadata = pageTitle("Providers and budgets");

const USAGE = { reserved: "In progress", settled: "Counted", released: "Not charged" } as const;
const PLURAL_UNITS: Record<string, string> = { credit: "credits", "US cent": "US cents" };

export default async function ProvidersPage() {
  const actor = await requireActor();
  const t = await getT();
  const [providers, usage] = await Promise.all([listProviderStatus(actor), listUsage(actor)]);
  const manage = can(actor, "providers.manage");
  return (
    <>
      <PageHeader title={t("Providers and budgets")} description={t("Work stops when a budget is reached. Days and months follow UAE time.")} />
      {providers.map((p) => {
        const info = PROVIDER_DEFAULTS[p.id];
        const c = p.config;
        return (
          <Section key={p.id} className="mb-6" title={`${info.label}${t.locale === "ar" ? "، " : ", "}${t.locale === "en" ? info.description.toLowerCase() : t(info.description)}`}>
            {p.configurationProblem ? <Notice title={t("Not configured")}>{t.message(p.configurationProblem)} {t("Keys are kept on the server and are never shown here.")}</Notice> : null}
            {c?.suspended_at ? (
              <Notice tone="bad" title={t("Suspended after an error")}>
                <p><span dir="auto">{c.suspended_reason ? t.message(c.suspended_reason) : ""}</span>{t.locale === "ar" ? "، " : ", "}{t.dateTime(c.suspended_at)}. {t("Fix the cause before resuming.")}</p>
                {manage ? <ActionButton size="sm" className="mt-2" action={resumeProviderAction.bind(null, p.id)} success={t("Provider resumed")}>{t("Resume")}</ActionButton> : null}
              </Notice>
            ) : null}
            <div className="grid gap-4 lg:grid-cols-2">
              <Panel className="p-4"><Facts items={[
                [t("Status"), <Status key="s" value={p.configurationProblem || !c?.enabled ? "paused" : c.suspended_at ? "failed" : "active"} label={p.configurationProblem ? t("Not configured") : !c?.enabled ? t("Off") : c.suspended_at ? t("Suspended") : t("Ready")} />],
                [t("Used today"), c ? t("{n} of {total}", { n: p.spend.today, total: t.count(c.daily_credit_budget, info.unit, PLURAL_UNITS[info.unit]) }) : null],
                [t("Used this month"), c ? t("{n} of {total}, about {cost}", { n: p.spend.month, total: t.count(c.monthly_credit_budget, info.unit, PLURAL_UNITS[info.unit]), cost: t.usd(p.spend.month * c.unit_cost_usd) }) : null],
                [t("Request limit"), c ? t("{n} a minute", { n: c.requests_per_minute }) : null],
              ]} /></Panel>
              {manage ? <Panel className="p-4"><ProviderForm id={p.id} unit={info.unit} values={{
                enabled: c?.enabled ?? true, daily: c?.daily_credit_budget ?? info.dailyCreditBudget, monthly: c?.monthly_credit_budget ?? info.monthlyCreditBudget,
                unit: c?.unit_cost_usd ?? info.unitCostUsd, rate: c?.requests_per_minute ?? info.requestsPerMinute,
              }} /></Panel> : null}
            </div>
          </Section>
        );
      })}
      <Section title={t("Recent requests")} className="mt-6">
        {usage.length ? (
          <TableWrap label={t("Recent requests")}><Table>
            <thead><tr><Th>{t("Time")}</Th><Th>{t("Request")}</Th><Th>{t("For")}</Th><Th className="text-end">{t("Estimated")}</Th><Th className="text-end">{t("Reported")}</Th><Th>{t("Outcome")}</Th></tr></thead>
            <tbody>{usage.map((u) => (
              <tr key={u.id}>
                <Td className="whitespace-nowrap">{t.dateTime(u.created_at)}</Td><Td><bdi dir="ltr">{PROVIDER_DEFAULTS[u.provider].label} {u.operation.replace(":", ", ")}</bdi></Td>
                <Td>{u.run_id ? <Link href={`/discover/runs/${u.run_id}`} className="hover:underline"><bdi>{u.campaign_name ?? t("Run")}</bdi></Link> : u.research_company_id ? <Link href={`/companies/${u.research_company_id}`} className="hover:underline"><bdi>{u.research_company}</bdi></Link> : <bdi>{u.campaign_name}</bdi>}</Td>
                <Td className="text-end tabular-nums">{u.estimated_credits}</Td><Td className="text-end tabular-nums">{u.actual_credits ?? <span className="text-muted-foreground">{t("Not reported")}</span>}{u.input_tokens !== null ? <span className="block whitespace-nowrap text-muted-foreground">{t("{input} in, {output} out", { input: u.input_tokens, output: u.output_tokens ?? 0 })}</span> : null}</Td>
                <Td>{t(USAGE[u.status])}{u.error_code ? <span className="block text-destructive" dir="ltr">{u.error_code.replace("_", " ")}{u.http_status ? ` (${u.http_status})` : ""}</span> : null}</Td>
              </tr>
            ))}</tbody>
          </Table></TableWrap>
        ) : <Empty title={t("No requests yet")} />}
      </Section>
    </>
  );
}
