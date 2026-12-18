import { Notice, PageHeader, Status, Table, TableWrap, Td, Th } from "@/components/app/page";
import { ROLE_LABELS } from "@/domain/labels";
import { accountsProblem } from "@/server/auth/admin";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { listMembers } from "@/server/services/admin";
import { AddMemberForm, MemberActions } from "./member-forms";
import { getT, pageTitle } from "@/app/locale";

export const generateMetadata = pageTitle("Members");

export default async function MembersPage() {
  const actor = await requireActor();
  const t = await getT();
  const members = await listMembers(actor);
  const manage = can(actor, "members.manage");
  const problem = manage ? accountsProblem() : null;
  return (
    <>
      <PageHeader title={t("Members")} />
      {problem ? <Notice title={t("Members cannot be added")}>{t.message(problem)}</Notice> : manage ? <AddMemberForm /> : null}
      <TableWrap label={t("Members")}><Table>
        <thead><tr><Th>{t("Name")}</Th><Th>{t("Role")}</Th><Th>{t("Status")}</Th><Th className="text-end">{t("Companies")}</Th><Th>{t("Joined")}</Th>{manage ? <Th><span className="sr-only">{t("Actions")}</span></Th> : null}</tr></thead>
        <tbody>{members.map((m) => (
          <tr key={m.id}>
            <Td><span className="font-medium"><bdi>{m.full_name ?? m.email}</bdi></span>{m.user_id === actor.userId ? ` ${t("(you)")}` : ""}{m.full_name ? <span className="block text-muted-foreground"><bdi dir="ltr">{m.email}</bdi></span> : null}</Td>
            <Td>{t(ROLE_LABELS[m.role])}</Td>
            <Td><Status value={m.status} label={t.in("member", { active: "Active", invited: "Invited", deactivated: "Deactivated" }[m.status])} /></Td>
            <Td className="text-end tabular-nums">{t.number(m.companies ?? 0)}</Td>
            <Td className="whitespace-nowrap">{m.joined_at ? t.date(m.joined_at) : <span className="text-muted-foreground">{t("Not yet")}</span>}</Td>
            {manage ? <Td><MemberActions id={m.id} role={m.role} status={m.status} name={m.full_name ?? m.email} companies={m.companies ?? 0} self={m.user_id === actor.userId} /></Td> : null}
          </tr>
        ))}</tbody>
      </Table></TableWrap>
      <dl className="mt-5 grid max-w-2xl gap-1.5 text-muted-foreground">
        <div><dt className="inline font-medium text-foreground">{t(ROLE_LABELS.admin)}: </dt><dd className="inline">{t("everything, including members, providers and deletion.")}</dd></div>
        <div><dt className="inline font-medium text-foreground">{t(ROLE_LABELS.manager)}: </dt><dd className="inline">{t("segments, all campaigns, assignments and duplicates.")}</dd></div>
        <div><dt className="inline font-medium text-foreground">{t(ROLE_LABELS.salesperson)}: </dt><dd className="inline">{t("own campaigns, imports, own and unassigned companies. Sees all companies.")}</dd></div>
      </dl>
    </>
  );
}
