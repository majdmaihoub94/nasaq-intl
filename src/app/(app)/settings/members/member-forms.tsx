"use client";

import { useT } from "@/components/app/i18n";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { changeMemberAction, inviteMemberAction } from "@/app/actions/settings";
import { ActionButton } from "@/components/app/action-button";
import { ActionForm, Field, SubmitButton } from "@/components/app/form";
import { Panel } from "@/components/app/page";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { ROLE_LABELS } from "@/domain/labels";

function useRoles() {
  const t = useT();
  return Object.entries(ROLE_LABELS).reverse().map(([k, v]) => <option key={k} value={k}>{t(v)}</option>);
}

export function InviteForm() {
  const [version, setVersion] = useState(0);
  const t = useT();
  const roles = useRoles();
  return (
    <Panel className="mb-5 p-4">
      <ActionForm key={version} action={inviteMemberAction} success={t("Invitation sent")} onSuccess={() => setVersion((v) => v + 1)}>
        <div className="grid gap-3 sm:grid-cols-[1fr_10rem_auto] sm:items-end">
          <Field label={t("Email")} name="email">{(c) => <Input {...c} type="email" autoComplete="off" dir="ltr" />}</Field>
          <Field label={t("Role")} name="role">{(c) => <NativeSelect {...c} defaultValue="salesperson">{roles}</NativeSelect>}</Field>
          <SubmitButton pendingText={t("Sending…")}>{t("Send invitation")}</SubmitButton>
        </div>
      </ActionForm>
    </Panel>
  );
}

export function MemberActions({ id, role, status, name, companies }: { id: string; role: string; status: string; name: string; companies: number }) {
  const [pending, start] = useTransition();
  const t = useT();
  const roles = useRoles();
  return (
    <div className="flex items-center justify-end gap-2">
      <NativeSelect aria-label={t("Role of {name}", { name })} value={role} disabled={pending || status === "deactivated"} className="w-32" onChange={(e) => {
        const next = e.target.value;
        start(async () => {
          const result = await changeMemberAction(id, { role: next }).catch(() => null);
          if (result?.ok) toast.success(t("Role updated"));
          else toast.error(result?.error ?? t("The server could not be reached. Try again."));
        });
      }}>{roles}</NativeSelect>
      {status === "deactivated"
        ? <ActionButton size="sm" variant="outline" action={changeMemberAction.bind(null, id, { status: "active" })} success={t("Member reactivated")}>{t("Reactivate")}</ActionButton>
        : <ActionButton size="sm" variant="ghost" action={changeMemberAction.bind(null, id, { status: "deactivated" })} success={t("Member deactivated")}
            confirm={{ title: t("Deactivate {name}?", { name }), body: `${t("They lose access immediately.")} ${companies ? t("{companies} will become unassigned.", { companies: t.count(companies, "company", "companies") }) : t("They own no companies.")} ${t("You can reactivate them later.")}`, button: t("Deactivate") }}>{t("Deactivate")}</ActionButton>}
    </div>
  );
}
