"use client";

import { useT } from "@/components/app/i18n";
import { addSuppressionAction } from "@/app/actions/sales";
import { ActionForm, Field, SubmitButton } from "@/components/app/form";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { CHANNEL_LABELS } from "@/domain/labels";
import { CHANNELS } from "@/domain/outreach";

export function SuppressionForm() {
  const t = useT();
  return (
    <ActionForm action={addSuppressionAction} success={t("Added to the list")} className="grid gap-3">
      <Field label={t("Kind")} name="kind">{(c) => <NativeSelect {...c} defaultValue="email"><option value="email">{t("Email address")}</option><option value="phone">{t("Phone number")}</option><option value="domain">{t("Company domain")}</option></NativeSelect>}</Field>
      <Field label={t("Address, number or domain")} name="value">{(c) => <Input {...c} autoComplete="off" dir="ltr" />}</Field>
      <Field label={t("Channel")} name="channel">{(c) => <NativeSelect {...c} defaultValue=""><option value="">{t("Every channel")}</option>{CHANNELS.map((ch) => <option key={ch} value={ch}>{t("{channel} only", { channel: t(CHANNEL_LABELS[ch]) })}</option>)}</NativeSelect>}</Field>
      <Field label={t("Reason")} name="reason" hint={t("For example: asked by phone on 3 March not to be called again.")}>{(c) => <Input {...c} dir="auto" />}</Field>
      <SubmitButton className="justify-self-start">{t("Add")}</SubmitButton>
    </ActionForm>
  );
}
