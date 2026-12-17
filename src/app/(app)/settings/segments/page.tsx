import Link from "next/link";
import { Empty, PageHeader, Status, Table, TableWrap, Td, Th } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { listSegments } from "@/server/services/segments";
import { getT, pageTitle } from "@/app/locale";

export const generateMetadata = pageTitle("Segments");

export default async function SegmentsPage() {
  const actor = await requireActor();
  const t = await getT();
  const segments = await listSegments(actor);
  return (
    <>
      <PageHeader title={t("Segments")} description={t("The types of company Nasaq looks for, and the keywords used to find them.")}>
        {can(actor, "segments.manage") ? <Button asChild><Link href="/settings/segments/new">{t("New segment")}</Link></Button> : null}
      </PageHeader>
      {segments.length ? (
        <TableWrap label={t("Segments")}><Table>
          <thead><tr><Th>{t("Segment")}</Th><Th className="text-end">{t("Priority")}</Th><Th className="text-end">{t("English keywords")}</Th><Th className="text-end">{t("Arabic keywords")}</Th><Th className="text-end">{t("Companies")}</Th><Th>{t("Status")}</Th></tr></thead>
          <tbody>{segments.map((s) => (
            <tr key={s.id} className="hover:bg-accent/60">
              <Td><Link href={`/settings/segments/${s.id}`} className="font-medium hover:underline"><bdi>{s.name}</bdi></Link></Td>
              <Td className="text-end tabular-nums">{s.priority_weight}</Td><Td className="text-end tabular-nums">{s.keywords_en}</Td><Td className="text-end tabular-nums">{s.keywords_ar}</Td>
              <Td className="text-end tabular-nums">{s.companies ? <Link href={`/companies?segment=${s.id}`} className="text-primary underline underline-offset-2">{t.number(s.companies)}</Link> : 0}</Td>
              <Td><Status value={s.is_active ? "active" : "paused"} label={s.is_active ? t("In use") : t("Off")} /></Td>
            </tr>
          ))}</tbody>
        </Table></TableWrap>
      ) : <Empty title={t("No segments yet")} />}
    </>
  );
}
