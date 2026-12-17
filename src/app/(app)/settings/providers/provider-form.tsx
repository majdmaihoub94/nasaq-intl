"use client";

import { saveProviderAction } from "@/app/actions/settings";
import { ActionForm, CheckField, Field, SubmitButton } from "@/components/app/form";
import { Input } from "@/components/ui/input";

export function ProviderForm({ id, unit, values }: { id: string; unit: string; values: { enabled: boolean; daily: number; monthly: number; unit: number; rate: number } }) {
  return (
    <ActionForm action={saveProviderAction.bind(null, id)} success="Limits saved" className="grid gap-4">
      <CheckField name="enabled" label="Use this provider" defaultChecked={values.enabled} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={`Daily budget in ${unit}s`} name="dailyCreditBudget">{(c) => <Input {...c} type="number" min={0} defaultValue={values.daily} />}</Field>
        <Field label={`Monthly budget in ${unit}s`} name="monthlyCreditBudget">{(c) => <Input {...c} type="number" min={0} defaultValue={values.monthly} />}</Field>
        <Field label={`Cost per ${unit} in USD`} name="unitCostUsd" hint="From your plan. Used for estimates.">{(c) => <Input {...c} type="number" min={0} step="0.0001" defaultValue={values.unit} />}</Field>
        <Field label="Requests per minute" name="requestsPerMinute" hint="Keep below your plan's limit.">{(c) => <Input {...c} type="number" min={1} defaultValue={values.rate} />}</Field>
      </div>
      <SubmitButton className="justify-self-start">Save limits</SubmitButton>
    </ActionForm>
  );
}
