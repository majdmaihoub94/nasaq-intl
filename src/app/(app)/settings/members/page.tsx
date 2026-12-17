import type { Metadata } from "next";
import { Notice, PageHeader, Status, Table, TableWrap, Td, Th } from "@/components/app/page";
import { ROLE_LABELS } from "@/domain/labels";
import { formatDate, formatNumber } from "@/lib/format";
import { invitationProblem } from "@/server/auth/admin";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { listMembers } from "@/server/services/admin";
import { InviteForm, MemberActions } from "./member-forms";

export const metadata: Metadata = { title: "Members" };

export default async function MembersPage() {
  const actor = await requireActor();
  const members = await listMembers(actor);
  const manage = can(actor, "members.manage");
  const problem = manage ? invitationProblem() : null;
  return (
    <>
      <PageHeader title="Members" />
      {problem ? <Notice title="Invitations are unavailable">{problem}</Notice> : manage ? <InviteForm /> : null}
      <TableWrap label="Members"><Table>
        <thead><tr><Th>Name</Th><Th>Role</Th><Th>Status</Th><Th className="text-right">Companies</Th><Th>Joined</Th>{manage ? <Th><span className="sr-only">Actions</span></Th> : null}</tr></thead>
        <tbody>{members.map((m) => (
          <tr key={m.id}>
            <Td><span className="font-medium"><bdi>{m.full_name ?? m.email}</bdi></span>{m.user_id === actor.userId ? " (you)" : ""}{m.full_name ? <span className="block text-muted-foreground">{m.email}</span> : null}</Td>
            <Td>{ROLE_LABELS[m.role]}</Td>
            <Td><Status value={m.status} label={{ active: "Active", invited: "Invited", deactivated: "Deactivated" }[m.status]} /></Td>
            <Td className="text-right tabular-nums">{formatNumber(m.companies ?? 0)}</Td>
            <Td className="whitespace-nowrap">{m.joined_at ? formatDate(m.joined_at) : <span className="text-muted-foreground">Not yet</span>}</Td>
            {manage ? <Td><MemberActions id={m.id} role={m.role} status={m.status} name={m.full_name ?? m.email} companies={m.companies ?? 0} /></Td> : null}
          </tr>
        ))}</tbody>
      </Table></TableWrap>
      <dl className="mt-5 grid max-w-2xl gap-1.5 text-muted-foreground">
        <div><dt className="inline font-medium text-foreground">Admin: </dt><dd className="inline">everything, including members, providers and deletion.</dd></div>
        <div><dt className="inline font-medium text-foreground">Manager: </dt><dd className="inline">segments, all campaigns, assignments and duplicates.</dd></div>
        <div><dt className="inline font-medium text-foreground">Salesperson: </dt><dd className="inline">own campaigns, imports, own and unassigned companies. Sees all companies.</dd></div>
      </dl>
    </>
  );
}
