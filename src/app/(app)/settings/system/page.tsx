import Link from "next/link";
import { retryJobAction } from "@/app/actions/discovery";
import { ActionButton } from "@/components/app/action-button";
import { AutoRefresh } from "@/components/app/client-bits";
import { Empty, Notice, PageHeader, Status, Table, TableWrap, Td, Th } from "@/components/app/page";
import { JOB_STATUS_LABELS } from "@/domain/labels";
import { personName } from "@/lib/format";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { isJobType, JOB_TYPES } from "@/server/queue/definitions";
import { systemStatus } from "@/server/services/admin";
import { getT, pageTitle } from "@/app/locale";

export const generateMetadata = pageTitle("Jobs");

export default async function SystemPage() {
  const actor = await requireActor();
  const t = await getT();
  const { worker, jobs } = await systemStatus(actor);
  const latest = new Set<string>();
  return (
    <>
      <AutoRefresh active={jobs.some((j) => ["queued", "running", "retrying"].includes(j.status))} every={5000} />
      <PageHeader title={t("Jobs")} description={worker === "online" ? t("The background worker is running.") : undefined} />
      {worker === "offline" ? <Notice tone="bad" title={t("The background worker is not running")}>{t("Jobs wait until it starts. Check the worker service.")}</Notice> : null}
      {worker === "unknown" ? <Notice tone="bad" title={t("The job queue cannot be reached")}>{t("Check REDIS_URL and the Redis service. Saved jobs start when it recovers.")}</Notice> : null}
      {jobs.length ? (
        <TableWrap label={t("Jobs")}><Table>
          <thead><tr><Th>{t("Job")}</Th><Th>{t("Status")}</Th><Th className="text-end">{t("Progress")}</Th><Th className="text-end">{t("Attempts")}</Th><Th>{t("Started by")}</Th><Th>{t("Created")}</Th><Th><span className="sr-only">{t("Actions")}</span></Th></tr></thead>
          <tbody>{jobs.map((j) => {
            // Newest first, so only the latest job of a run can be retried.
            const subject = `${j.type}:${j.idempotency_key}`;
            const isLatest = !latest.has(subject);
            latest.add(subject);
            const label = isJobType(j.type) ? t(JOB_TYPES[j.type].label) : j.type;
            return (
              <tr key={j.id}>
                <Td className="min-w-48">{j.run_id ? <Link href={`/discover/runs/${j.run_id}`} className="font-medium hover:underline">{label}</Link> : j.research_company_id ? <Link href={`/companies/${j.research_company_id}`} className="font-medium hover:underline">{label}</Link> : label}{j.campaign_name ? <span className="block text-muted-foreground"><bdi>{j.campaign_name}</bdi></span> : null}{j.research_company ? <span className="block text-muted-foreground"><bdi>{j.research_company}</bdi></span> : null}{j.error_message ? <span className="block max-w-96 text-destructive">{t.message(j.error_message)}</span> : null}</Td>
                <Td><Status value={j.status} label={t(JOB_STATUS_LABELS[j.status])} /></Td>
                <Td className="text-end tabular-nums">{j.progress_done} / {j.progress_total}</Td><Td className="text-end tabular-nums">{j.attempts} / {j.max_attempts}</Td>
                <Td><bdi>{j.creator_email ? personName(j.creator_name, j.creator_email) : t.in("job", "Schedule")}</bdi></Td><Td className="whitespace-nowrap">{t.dateTime(j.created_at)}</Td>
                <Td>{j.status === "dead_letter" && isLatest && (can(actor, "jobs.manage_any") || j.created_by === actor.userId) ? <ActionButton size="sm" variant="outline" action={retryJobAction.bind(null, j.id)} success={t("Trying again")}>{t("Try again")}</ActionButton> : null}</Td>
              </tr>
            );
          })}</tbody>
        </Table></TableWrap>
      ) : <Empty title={t("No jobs yet")}>{t("Campaign runs, imports and research appear here.")}</Empty>}
    </>
  );
}
