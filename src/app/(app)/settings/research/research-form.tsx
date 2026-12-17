"use client";

import { saveResearchSettingsAction } from "@/app/actions/research";
import { saveContactSettingsAction } from "@/app/actions/sales";
import { ActionForm, CheckField, Field, SubmitButton } from "@/components/app/form";
import { Input } from "@/components/ui/input";

export function ResearchSettingsForm({ values }: { values: { maxPages: number; maxAttempts: number; auto: boolean; minRelevance: number } }) {
  return (
    <ActionForm action={saveResearchSettingsAction} success="Settings saved" className="grid gap-4">
      <Field label="Pages to read for each company" name="maxPages" hint="Each page costs one Firecrawl credit and adds to the cost of the Claude request.">{(c) => <Input {...c} type="number" min={1} max={15} defaultValue={values.maxPages} className="max-w-32" />}</Field>
      <Field label="Times a company can be researched in 30 days" name="maxAttempts">{(c) => <Input {...c} type="number" min={1} max={20} defaultValue={values.maxAttempts} className="max-w-32" />}</Field>
      <CheckField name="auto" label="Research strong search results automatically" hint="Applies to new companies that a campaign accepts without review. Budgets still apply." defaultChecked={values.auto} />
      <Field label="Lowest relevance for automatic research" name="autoMinRelevance" hint="From 0 to 100, as shown on search results.">{(c) => <Input {...c} type="number" min={0} max={100} defaultValue={values.minRelevance} className="max-w-32" />}</Field>
      <SubmitButton className="justify-self-start">Save settings</SubmitButton>
    </ActionForm>
  );
}

export function ContactSettingsForm({ maxReveals }: { maxReveals: number }) {
  return (
    <ActionForm action={saveContactSettingsAction} success="Settings saved" className="grid gap-4">
      <Field label="People to reveal in each Apollo search" name="maxReveals" hint="Apollo charges a credit for each person revealed. Decision-makers are revealed first. Use 0 to rely on Hunter alone.">{(c) => <Input {...c} type="number" min={0} max={10} defaultValue={maxReveals} className="max-w-32" />}</Field>
      <SubmitButton className="justify-self-start">Save contact settings</SubmitButton>
    </ActionForm>
  );
}
