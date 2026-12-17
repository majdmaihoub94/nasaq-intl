"use client";

import { saveOrganisationAction } from "@/app/actions/settings";
import { ActionForm, Field, SubmitButton } from "@/components/app/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export function OrganisationForm({ name, retention, domains }: { name: string; retention: number; domains: string }) {
  return (
    <ActionForm action={saveOrganisationAction} success="Settings saved" className="grid gap-4">
      <Field label="Organisation name" name="name">{(c) => <Input {...c} defaultValue={name} dir="auto" />}</Field>
      <Field label="Keep search excerpts for (days)" name="snippetRetentionDays" hint="Text copied from search results is cleared after this. Companies and their sources stay.">{(c) => <Input {...c} type="number" min={7} max={730} defaultValue={retention} className="max-w-32" />}</Field>
      <Field label="Excluded websites" name="excludedDomains" optional hint="One per line. Directories, portals and competitors that should never become companies. Subdomains are included.">{(c) => <Textarea {...c} rows={12} className="max-h-96" defaultValue={domains} />}</Field>
      <SubmitButton className="justify-self-start">Save settings</SubmitButton>
    </ActionForm>
  );
}
