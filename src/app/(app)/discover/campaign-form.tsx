"use client";

import { useState } from "react";
import { saveCampaignAction } from "@/app/actions/discovery";
import { ActionForm, CheckboxGroup, Field, SubmitButton } from "@/components/app/form";
import { Panel } from "@/components/app/page";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { CREDITS_PER_SEARCH, type SearchDepth } from "@/domain/discovery/plan";
import { EMIRATE_NAMES, EMIRATES, type Emirate } from "@/domain/geography";
import { FREQUENCY_LABELS } from "@/domain/labels";
import { useT } from "@/components/app/i18n";

export interface CampaignValues {
  name: string; segmentId: string; emirates: Emirate[]; city: string; district: string; languages: string[]; extraKeywords: string; excludedKeywords: string;
  maxResults: number; maxQueries: number; researchDepth: SearchDepth; dailyCreditBudget: number; frequency: string; assignedTo: string;
}

export function CampaignForm({ id, values, segments, members, canAssignOthers }: {
  id: string | null; values: CampaignValues; segments: { id: string; name: string; keywords: number }[]; members: { id: string; name: string }[]; canAssignOthers: boolean;
}) {
  const [searches, setSearches] = useState(String(values.maxQueries));
  const [depth, setDepth] = useState<SearchDepth>(values.researchDepth);
  const credits = (Number(searches) || 0) * CREDITS_PER_SEARCH[depth];
  const t = useT();
  return (
    <ActionForm action={saveCampaignAction.bind(null, id)} success={id ? t("Campaign updated") : t("Campaign created")} className="grid max-w-3xl gap-5">
      <Panel className="grid gap-4 p-4">
        <h2 className="text-base font-semibold">{t("What to find")}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("Campaign name")} name="name">{(c) => <Input {...c} defaultValue={values.name} placeholder={t("Dubai villa designers")} dir="auto" />}</Field>
          <Field label={t("Segment")} name="segmentId">{(c) => (
            <NativeSelect {...c} defaultValue={values.segmentId}><option value="">{t("Choose a segment")}</option>{segments.map((s) => <option key={s.id} value={s.id}>{s.name} ({t.count(s.keywords, "keyword")})</option>)}</NativeSelect>
          )}</Field>
        </div>
        <CheckboxGroup legend={t("Languages")} name="languages" selected={values.languages} options={[{ value: "en", label: t("English") }, { value: "ar", label: t("Arabic") }]} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("Extra keywords")} name="extraKeywords" optional hint={t("One per line. Searched before the segment's own keywords.")}>{(c) => <Textarea {...c} rows={3} dir="auto" defaultValue={values.extraKeywords} />}</Field>
          <Field label={t("Excluded keywords")} name="excludedKeywords" optional hint={t("One per line. Added to the segment's exclusions.")}>{(c) => <Textarea {...c} rows={3} dir="auto" defaultValue={values.excludedKeywords} />}</Field>
        </div>
      </Panel>
      <Panel className="grid gap-4 p-4">
        <h2 className="text-base font-semibold">{t("Where to look")}</h2>
        <CheckboxGroup legend={t("Emirates")} name="emirates" selected={values.emirates} options={EMIRATES.map((e) => ({ value: e, label: EMIRATE_NAMES[e][t.locale] }))} hint={t("Country is the United Arab Emirates.")} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("City")} name="city" optional>{(c) => <Input {...c} defaultValue={values.city} placeholder={t("Al Ain")} dir="auto" />}</Field>
          <Field label={t("District")} name="district" optional>{(c) => <Input {...c} defaultValue={values.district} placeholder={t("Al Quoz")} dir="auto" />}</Field>
        </div>
      </Panel>
      <Panel className="grid gap-4 p-4">
        <h2 className="text-base font-semibold">{t("Limits")}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("Searches per run")} name="maxQueries" hint={t("Uses up to {credits} per run. Later runs continue with the next searches.", { credits: t.count(credits, "credit") })}>{(c) => <Input {...c} type="number" min={1} max={100} value={searches} onChange={(e) => setSearches(e.target.value)} />}</Field>
          <Field label={t("Search depth")} name="researchDepth" hint={t("Advanced finds more relevant pages and costs twice as much.")}>{(c) => (
            <NativeSelect {...c} value={depth} onChange={(e) => setDepth(e.target.value as SearchDepth)}><option value="basic">{t("Basic, 1 credit per search")}</option><option value="advanced">{t("Advanced, 2 credits per search")}</option></NativeSelect>
          )}</Field>
          <Field label={t("Maximum companies per run")} name="maxResults" hint={t("Includes results waiting for review.")}>{(c) => <Input {...c} type="number" min={1} max={500} defaultValue={values.maxResults} />}</Field>
          <Field label={t("Daily budget in credits")} name="dailyCreditBudget" hint={t("The organisation's own limits also apply.")}>{(c) => <Input {...c} type="number" min={1} max={10000} defaultValue={values.dailyCreditBudget} />}</Field>
        </div>
      </Panel>
      <Panel className="grid gap-4 p-4 sm:grid-cols-2">
        <h2 className="text-base font-semibold sm:col-span-2">{t("Schedule and ownership")}</h2>
        <Field label={t("Frequency")} name="frequency" hint={t("Scheduled runs start at about 07:00 UAE time.")}>{(c) => <NativeSelect {...c} defaultValue={values.frequency}>{Object.entries(FREQUENCY_LABELS).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</NativeSelect>}</Field>
        <Field label={t("Salesperson")} name="assignedTo" optional hint={t("New companies from this campaign are assigned to them.")}>{(c) => (
          <NativeSelect {...c} defaultValue={values.assignedTo}><option value="">{t("Nobody, leave unassigned")}</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</NativeSelect>
        )}</Field>
        {canAssignOthers ? null : <p className="text-muted-foreground sm:col-span-2">{t("You can assign campaigns to yourself. Managers can assign them to anyone.")}</p>}
      </Panel>
      <SubmitButton className="justify-self-start">{id ? t("Save campaign") : t("Create campaign")}</SubmitButton>
    </ActionForm>
  );
}
