import type { Metadata } from "next";
import { removeSuppressionAction } from "@/app/actions/sales";
import { ActionButton } from "@/components/app/action-button";
import { FilterBar } from "@/components/app/client-bits";
import { Empty, PageHeader, Pagination, Panel, Section, Table, TableWrap, Td, Th } from "@/components/app/page";
import { Input } from "@/components/ui/input";
import { CHANNEL_LABELS } from "@/domain/labels";
import { formatDate, personName } from "@/lib/format";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { listSuppression, SUPPRESSION_PAGE, suppressionFilters } from "@/server/services/suppression";
import { SuppressionForm } from "./suppression-form";

export const metadata: Metadata = { title: "Do not contact" };

const KINDS = { email: "Email address", phone: "Phone number", domain: "Company domain" } as const;

export default async function DoNotContactPage({ searchParams }: PageProps<"/settings/do-not-contact">) {
  const actor = await requireActor();
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const filters = suppressionFilters.parse({ q: one(params.q) ?? "", page: one(params.page) ?? 1 });
  const { rows, total } = await listSuppression(actor, filters);
  const removable = can(actor, "suppression.remove");
  return (
    <>
      <PageHeader title="Do not contact" description="People and companies who must not be approached. Drafts, approvals and recorded contact are refused for them." />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0">
          <FilterBar><Input type="search" name="q" defaultValue={filters.q} placeholder="Search addresses, numbers and domains" aria-label="Search the list" className="col-span-2 md:w-72" /></FilterBar>
          {rows.length ? (
            <>
              <TableWrap label="Do not contact"><Table>
                <thead><tr><Th>Who</Th><Th>Channel</Th><Th>Reason</Th><Th>Added</Th>{removable ? <Th><span className="sr-only">Remove</span></Th> : null}</tr></thead>
                <tbody>{rows.map((r) => (
                  <tr key={r.id}>
                    <Td className="break-all"><span className="block">{r.value}</span><span className="text-muted-foreground">{KINDS[r.kind as keyof typeof KINDS] ?? r.kind}</span></Td>
                    <Td className="whitespace-nowrap">{r.channel ? CHANNEL_LABELS[r.channel] : "All"}</Td>
                    <Td dir="auto">{r.reason}</Td>
                    <Td className="whitespace-nowrap">{formatDate(r.created_at)}<span className="block text-muted-foreground"><bdi>{r.creator_email ? personName(r.creator_name, r.creator_email) : "System"}</bdi></span></Td>
                    {removable ? <Td><ActionButton size="sm" variant="ghost" action={removeSuppressionAction.bind(null, r.id)} success="Removed from the list"
                      confirm={{ title: "Remove from the list?", body: "Only remove an entry added by mistake, or when the person has asked to be contacted again. Record why in the company's activity.", button: "Remove" }}>Remove</ActionButton></Td> : null}
                  </tr>
                ))}</tbody>
              </Table></TableWrap>
              <Pagination page={filters.page} pageSize={SUPPRESSION_PAGE} total={total} href={(page) => `/settings/do-not-contact?${new URLSearchParams({ ...(filters.q ? { q: filters.q } : {}), ...(page > 1 ? { page: String(page) } : {}) })}`} />
            </>
          ) : <Empty title={filters.q ? "Nothing matches" : "Nobody is on the list"}>{filters.q ? null : "People who ask not to be contacted are added when that outcome is recorded."}</Empty>}
        </div>
        <Section title="Add to the list">
          <Panel className="p-4"><SuppressionForm /></Panel>
          <p className="mt-2 text-muted-foreground">Anyone can add an entry. {removable ? "Only admins can remove one." : "Only an admin can remove one."}</p>
        </Section>
      </div>
    </>
  );
}
