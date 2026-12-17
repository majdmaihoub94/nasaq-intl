"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { changeMemberAction, inviteMemberAction } from "@/app/actions/settings";
import { ActionButton } from "@/components/app/action-button";
import { ActionForm, Field, SubmitButton } from "@/components/app/form";
import { Panel } from "@/components/app/page";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { ROLE_LABELS } from "@/domain/labels";
import { count } from "@/lib/format";

const roles = Object.entries(ROLE_LABELS).reverse().map(([k, v]) => <option key={k} value={k}>{v}</option>);

export function InviteForm() {
  const [version, setVersion] = useState(0);
  return (
    <Panel className="mb-5 p-4">
      <ActionForm key={version} action={inviteMemberAction} success="Invitation sent" onSuccess={() => setVersion((v) => v + 1)}>
        <div className="grid gap-3 sm:grid-cols-[1fr_10rem_auto] sm:items-end">
          <Field label="Email" name="email">{(c) => <Input {...c} type="email" autoComplete="off" />}</Field>
          <Field label="Role" name="role">{(c) => <NativeSelect {...c} defaultValue="salesperson">{roles}</NativeSelect>}</Field>
          <SubmitButton pendingText="Sending…">Send invitation</SubmitButton>
        </div>
      </ActionForm>
    </Panel>
  );
}

export function MemberActions({ id, role, status, name, companies }: { id: string; role: string; status: string; name: string; companies: number }) {
  const [pending, start] = useTransition();
  return (
    <div className="flex items-center justify-end gap-2">
      <NativeSelect aria-label={`Role of ${name}`} value={role} disabled={pending || status === "deactivated"} className="w-32" onChange={(e) => {
        const next = e.target.value;
        start(async () => {
          const result = await changeMemberAction(id, { role: next }).catch(() => null);
          if (result?.ok) toast.success("Role updated");
          else toast.error(result?.error ?? "The server could not be reached. Try again.");
        });
      }}>{roles}</NativeSelect>
      {status === "deactivated"
        ? <ActionButton size="sm" variant="outline" action={changeMemberAction.bind(null, id, { status: "active" })} success="Member reactivated">Reactivate</ActionButton>
        : <ActionButton size="sm" variant="ghost" action={changeMemberAction.bind(null, id, { status: "deactivated" })} success="Member deactivated"
            confirm={{ title: `Deactivate ${name}?`, body: `They lose access immediately. ${companies ? `${count(companies, "company", "companies")} will become unassigned.` : "They own no companies."} You can reactivate them later.`, button: "Deactivate" }}>Deactivate</ActionButton>}
    </div>
  );
}
