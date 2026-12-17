import type { Metadata } from "next";
import Link from "next/link";
import { Empty, PageHeader, Status, Table, TableWrap, Td, Th } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/format";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { listSegments } from "@/server/services/segments";

export const metadata: Metadata = { title: "Segments" };

export default async function SegmentsPage() {
  const actor = await requireActor();
  const segments = await listSegments(actor);
  return (
    <>
      <PageHeader title="Segments" description="The types of company Nasaq looks for, and the keywords used to find them.">
        {can(actor, "segments.manage") ? <Button asChild><Link href="/settings/segments/new">New segment</Link></Button> : null}
      </PageHeader>
      {segments.length ? (
        <TableWrap label="Segments"><Table>
          <thead><tr><Th>Segment</Th><Th className="text-right">Priority</Th><Th className="text-right">English keywords</Th><Th className="text-right">Arabic keywords</Th><Th className="text-right">Companies</Th><Th>Status</Th></tr></thead>
          <tbody>{segments.map((s) => (
            <tr key={s.id} className="hover:bg-accent/60">
              <Td><Link href={`/settings/segments/${s.id}`} className="font-medium hover:underline"><bdi>{s.name}</bdi></Link></Td>
              <Td className="text-right tabular-nums">{s.priority_weight}</Td><Td className="text-right tabular-nums">{s.keywords_en}</Td><Td className="text-right tabular-nums">{s.keywords_ar}</Td>
              <Td className="text-right tabular-nums">{s.companies ? <Link href={`/companies?segment=${s.id}`} className="text-primary underline underline-offset-2">{formatNumber(s.companies)}</Link> : 0}</Td>
              <Td><Status value={s.is_active ? "active" : "paused"} label={s.is_active ? "In use" : "Off"} /></Td>
            </tr>
          ))}</tbody>
        </Table></TableWrap>
      ) : <Empty title="No segments yet" />}
    </>
  );
}
