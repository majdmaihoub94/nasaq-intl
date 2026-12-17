"use client";

import { addSuppressionAction } from "@/app/actions/sales";
import { ActionForm, Field, SubmitButton } from "@/components/app/form";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { CHANNEL_LABELS } from "@/domain/labels";
import { CHANNELS } from "@/domain/outreach";

export function SuppressionForm() {
  return (
    <ActionForm action={addSuppressionAction} success="Added to the list" className="grid gap-3">
      <Field label="Kind" name="kind">{(c) => <NativeSelect {...c} defaultValue="email"><option value="email">Email address</option><option value="phone">Phone number</option><option value="domain">Company domain</option></NativeSelect>}</Field>
      <Field label="Address, number or domain" name="value">{(c) => <Input {...c} autoComplete="off" />}</Field>
      <Field label="Channel" name="channel">{(c) => <NativeSelect {...c} defaultValue=""><option value="">Every channel</option>{CHANNELS.map((ch) => <option key={ch} value={ch}>{CHANNEL_LABELS[ch]} only</option>)}</NativeSelect>}</Field>
      <Field label="Reason" name="reason" hint="For example: asked by phone on 3 March not to be called again.">{(c) => <Input {...c} dir="auto" />}</Field>
      <SubmitButton className="justify-self-start">Add</SubmitButton>
    </ActionForm>
  );
}
