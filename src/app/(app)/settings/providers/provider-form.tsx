"use client";

import { saveProviderAction } from "@/app/actions/settings";
import { ActionForm, CheckField, Field, SubmitButton } from "@/components/app/form";
import { Input } from "@/components/ui/input";
import { useT } from "@/components/app/i18n";

export function ProviderForm({ id, unit, values }: { id: string; unit: string; values: { enabled: boolean; daily: number; monthly: number; unit: number; rate: number } }) {
  const t = useT();
  return (
    <ActionForm action={saveProviderAction.bind(null, id)} success={t("Limits saved")} className="grid gap-4">
      <CheckField name="enabled" label={t("Use this provider")} defaultChecked={values.enabled} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("Daily budget in {units}", { units: t.in("units", `${unit}s`) })} name="dailyCreditBudget">{(c) => <Input {...c} type="number" min={0} defaultValue={values.daily} />}</Field>
        <Field label={t("Monthly budget in {units}", { units: t.in("units", `${unit}s`) })} name="monthlyCreditBudget">{(c) => <Input {...c} type="number" min={0} defaultValue={values.monthly} />}</Field>
        <Field label={t("Cost per {unit} in USD", { unit: t.in("unit", unit) })} name="unitCostUsd" hint={t("From your plan. Used for estimates.")}>{(c) => <Input {...c} type="number" min={0} step="0.0001" defaultValue={values.unit} />}</Field>
        <Field label={t("Requests per minute")} name="requestsPerMinute" hint={t("Keep below your plan's limit.")}>{(c) => <Input {...c} type="number" min={1} defaultValue={values.rate} />}</Field>
      </div>
      <SubmitButton className="justify-self-start">{t("Save limits")}</SubmitButton>
    </ActionForm>
  );
}
