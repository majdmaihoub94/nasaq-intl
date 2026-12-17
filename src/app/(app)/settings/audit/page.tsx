import Link from "next/link";
import { z } from "zod";
import { Empty, PageHeader, Table, TableWrap, Td, Th } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { personName } from "@/lib/format";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { listAudit } from "@/server/services/admin";
import { getT, pageTitle } from "@/app/locale";

export const generateMetadata = pageTitle("Audit log");

export default async function AuditPage({ searchParams }: PageProps<"/settings/audit">) {
  const actor = await requireActor();
  const t = await getT();
  if (!can(actor, "audit.read")) return <Empty title={t("Only admins can read the audit log")} />;
  const page = z.coerce.number().int().min(1).max(10_000).catch(1).parse((await searchParams).page ?? 1);
  const rows = await listAudit(actor, page);
  return (
    <>
      <PageHeader title={t("Audit log")} description={t("Who changed what. Entries cannot be edited.")} />
      {rows.length ? (
        <>
          <TableWrap label={t("Audit log")}><Table>
            <thead><tr><Th>{t("Time")}</Th><Th>{t("Person")}</Th><Th>{t("Action")}</Th><Th>{t("Details")}</Th></tr></thead>
            <tbody>{rows.slice(0, 50).map((r) => (
              <tr key={r.id}><Td className="whitespace-nowrap">{t.dateTime(r.created_at)}</Td><Td><bdi>{r.actor_email ? personName(r.actor_name, r.actor_email) : t("System")}</bdi></Td><Td className="whitespace-nowrap" dir="ltr">{r.action}</Td>
                <Td className="max-w-md break-words text-muted-foreground"><code className="text-xs" dir="ltr">{JSON.stringify(r.details) === "{}" ? "" : JSON.stringify(r.details)}</code></Td></tr>
            ))}</tbody>
          </Table></TableWrap>
          <div className="mt-3 flex justify-end gap-2">
            {page > 1 ? <Button asChild size="sm" variant="outline"><Link href={`/settings/audit?page=${page - 1}`}>{t("Newer")}</Link></Button> : null}
            {rows.length > 50 ? <Button asChild size="sm" variant="outline"><Link href={`/settings/audit?page=${page + 1}`}>{t("Older")}</Link></Button> : null}
          </div>
        </>
      ) : <Empty title={t("No entries")} />}
    </>
  );
}
