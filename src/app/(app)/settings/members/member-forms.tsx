"use client";

import { useT } from "@/components/app/i18n";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { addMemberAction, changeMemberAction, setMemberPasswordAction } from "@/app/actions/settings";
import { ActionButton } from "@/components/app/action-button";
import { ActionForm, Field, SubmitButton } from "@/components/app/form";
import { Panel } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { ROLE_LABELS } from "@/domain/labels";

function useRoles() {
  const t = useT();
  return Object.entries(ROLE_LABELS).reverse().map(([k, v]) => <option key={k} value={k}>{t(v)}</option>);
}

export function AddMemberForm() {
  const [version, setVersion] = useState(0);
  const t = useT();
  const roles = useRoles();
  return (
    <Panel className="mb-5 p-4">
      <ActionForm key={version} action={addMemberAction} success={t("Member added. They can sign in now.")} onSuccess={() => setVersion((v) => v + 1)}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_9rem_auto] lg:items-end">
          <Field label={t("Name")} name="fullName">{(c) => <Input {...c} autoComplete="off" dir="auto" />}</Field>
          <Field label={t("Email")} name="email">{(c) => <Input {...c} type="email" autoComplete="off" dir="ltr" />}</Field>
          <Field label={t("Password")} name="password" hint={t("At least 12 characters")}>{(c) => <Input {...c} type="password" autoComplete="new-password" dir="ltr" />}</Field>
          <Field label={t("Role")} name="role">{(c) => <NativeSelect {...c} defaultValue="salesperson">{roles}</NativeSelect>}</Field>
          <SubmitButton pendingText={t("Adding…")}>{t("Add member")}</SubmitButton>
        </div>
      </ActionForm>
      <p className="mt-3 text-muted-foreground">{t("Give them the email and password yourself. They can change the password after signing in.")}</p>
    </Panel>
  );
}

function SetPassword({ id, name }: { id: string; name: string }) {
  const [open, setOpen] = useState(false);
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="ghost">{t("Set password")}</Button></DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader><DialogTitle>{t("Set a password for {name}", { name })}</DialogTitle><DialogDescription>{t("Their old password stops working. Give them the new one yourself.")}</DialogDescription></DialogHeader>
        <ActionForm action={setMemberPasswordAction.bind(null, id)} success={t("Password set")} onSuccess={() => setOpen(false)} className="grid gap-3">
          <Field label={t("New password")} name="password" hint={t("At least 12 characters")}>{(c) => <Input {...c} type="password" autoComplete="new-password" dir="ltr" />}</Field>
          <SubmitButton className="justify-self-end">{t("Set password")}</SubmitButton>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}

export function MemberActions({ id, role, status, name, companies, self }: { id: string; role: string; status: string; name: string; companies: number; self: boolean }) {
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
      {status !== "deactivated" && !self ? <SetPassword id={id} name={name} /> : null}
      {status === "deactivated"
        ? <ActionButton size="sm" variant="outline" action={changeMemberAction.bind(null, id, { status: "active" })} success={t("Member reactivated")}>{t("Reactivate")}</ActionButton>
        : <ActionButton size="sm" variant="ghost" action={changeMemberAction.bind(null, id, { status: "deactivated" })} success={t("Member deactivated")}
            confirm={{ title: t("Deactivate {name}?", { name }), body: `${t("They lose access immediately.")} ${companies ? t("{companies} will become unassigned.", { companies: t.count(companies, "company", "companies") }) : t("They own no companies.")} ${t("You can reactivate them later.")}`, button: t("Deactivate") }}>{t("Deactivate")}</ActionButton>}
    </div>
  );
}
