"use client";

import { useT } from "@/components/app/i18n";
import { saveSegmentAction } from "@/app/actions/settings";
import { ActionForm, CheckboxGroup, CheckField, Field, SubmitButton } from "@/components/app/form";
import { Panel } from "@/components/app/page";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { EMIRATE_NAMES, EMIRATES } from "@/domain/geography";

export interface SegmentValues {
  name: string; description: string; priorityWeight: number; isActive: boolean; emirates: string[]; relevantServices: string[]; targetJobTitles: string[]; qualificationCriteria: string[];
  partnershipOpportunities: string; outreachApproach: string; keywordsEn: string[]; keywordsAr: string[]; excludedEn: string[]; excludedAr: string[];
}

export function SegmentForm({ id, values, readOnly }: { id: string | null; values: SegmentValues; readOnly: boolean }) {
  const t = useT();
  const list = (name: keyof SegmentValues & string, label: string, hint?: string, rtl = false) => (
    <Field label={t(label)} name={name} optional hint={hint ? t(hint) : undefined}>{(c) => <Textarea {...c} rows={4} dir={rtl ? "rtl" : "auto"} lang={rtl ? "ar" : undefined} defaultValue={(values[name] as string[]).join("\n")} />}</Field>
  );
  return (
    <ActionForm action={saveSegmentAction.bind(null, id)} success={t("Segment saved")} className="max-w-3xl">
      <fieldset disabled={readOnly} className="grid gap-5">
        <Panel className="grid gap-4 p-4">
          <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
            <Field label={t("Name")} name="name">{(c) => <Input {...c} defaultValue={values.name} dir="auto" />}</Field>
            <Field label={t("Priority")} name="priorityWeight" hint={t("0 to 100")}>{(c) => <Input {...c} type="number" min={0} max={100} defaultValue={values.priorityWeight} />}</Field>
          </div>
          <Field label={t("Description")} name="description" optional>{(c) => <Textarea {...c} rows={2} dir="auto" defaultValue={values.description} />}</Field>
          <CheckField name="isActive" label={t("Use this segment for new campaigns")} defaultChecked={values.isActive} />
        </Panel>
        <Panel className="grid gap-4 p-4">
          <div><h2 className="text-base font-semibold">{t("Search keywords")}</h2><p className="text-muted-foreground">{t("One per line. Put the most useful first, because a limited run searches from the top.")}</p></div>
          <div className="grid gap-4 sm:grid-cols-2">
            {list("keywordsEn", "English keywords")}{list("keywordsAr", "Arabic keywords", undefined, true)}
            {list("excludedEn", "Excluded in English", "Results with these in the title are rejected.")}{list("excludedAr", "Excluded in Arabic", undefined, true)}
          </div>
          <CheckboxGroup legend={t("Usual coverage")} name="emirates" selected={values.emirates} options={EMIRATES.map((e) => ({ value: e, label: EMIRATE_NAMES[e][t.locale] }))} />
        </Panel>
        <Panel className="grid gap-4 p-4">
          <div><h2 className="text-base font-semibold">{t("Sales guidance")}</h2><p className="text-muted-foreground">{t("Shown on every company in this segment.")}</p></div>
          <div className="grid gap-4 sm:grid-cols-2">{list("relevantServices", "Relevant Nasaq services", "One per line")}{list("targetJobTitles", "Job titles to approach", "One per line")}</div>
          {list("qualificationCriteria", "Qualification criteria", "One per line")}
          <Field label={t("Partnership opportunity")} name="partnershipOpportunities" optional>{(c) => <Textarea {...c} rows={2} dir="auto" defaultValue={values.partnershipOpportunities} />}</Field>
          <Field label={t("Preferred approach")} name="outreachApproach" optional>{(c) => <Textarea {...c} rows={2} dir="auto" defaultValue={values.outreachApproach} />}</Field>
        </Panel>
        {readOnly ? <p className="text-muted-foreground">{t("Managers and admins can change segments.")}</p> : <SubmitButton className="justify-self-start">{id ? t("Save segment") : t("Create segment")}</SubmitButton>}
      </fieldset>
    </ActionForm>
  );
}
