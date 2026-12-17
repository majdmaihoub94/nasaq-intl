"use client";

import { useT } from "@/components/app/i18n";
import { saveResearchSettingsAction } from "@/app/actions/research";
import { saveContactSettingsAction } from "@/app/actions/sales";
import { ActionForm, CheckField, Field, SubmitButton } from "@/components/app/form";
import { Input } from "@/components/ui/input";

export function ResearchSettingsForm({ values }: { values: { maxPages: number; maxAttempts: number; auto: boolean; minRelevance: number } }) {
  const t = useT();
  return (
    <ActionForm action={saveResearchSettingsAction} success={t("Settings saved")} className="grid gap-4">
      <Field label={t("Pages to read for each company")} name="maxPages" hint={t("Each page costs one Firecrawl credit and adds to the cost of the Claude request.")}>{(c) => <Input {...c} type="number" min={1} max={15} defaultValue={values.maxPages} className="max-w-32" />}</Field>
      <Field label={t("Times a company can be researched in 30 days")} name="maxAttempts">{(c) => <Input {...c} type="number" min={1} max={20} defaultValue={values.maxAttempts} className="max-w-32" />}</Field>
      <CheckField name="auto" label={t("Research strong search results automatically")} hint={t("Applies to new companies that a campaign accepts without review. Budgets still apply.")} defaultChecked={values.auto} />
      <Field label={t("Lowest relevance for automatic research")} name="autoMinRelevance" hint={t("From 0 to 100, as shown on search results.")}>{(c) => <Input {...c} type="number" min={0} max={100} defaultValue={values.minRelevance} className="max-w-32" />}</Field>
      <SubmitButton className="justify-self-start">{t("Save settings")}</SubmitButton>
    </ActionForm>
  );
}

export function ContactSettingsForm({ maxReveals }: { maxReveals: number }) {
  const t = useT();
  return (
    <ActionForm action={saveContactSettingsAction} success={t("Settings saved")} className="grid gap-4">
      <Field label={t("People to reveal in each Apollo search")} name="maxReveals" hint={t("Apollo charges a credit for each person revealed. Decision-makers are revealed first. Use 0 to rely on Hunter alone.")}>{(c) => <Input {...c} type="number" min={0} max={10} defaultValue={maxReveals} className="max-w-32" />}</Field>
      <SubmitButton className="justify-self-start">{t("Save contact settings")}</SubmitButton>
    </ActionForm>
  );
}
