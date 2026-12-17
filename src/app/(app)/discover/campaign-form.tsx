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
import { count } from "@/lib/format";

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
  return (
    <ActionForm action={saveCampaignAction.bind(null, id)} success={id ? "Campaign updated" : "Campaign created"} className="grid max-w-3xl gap-5">
      <Panel className="grid gap-4 p-4">
        <h2 className="text-base font-semibold">What to find</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Campaign name" name="name">{(c) => <Input {...c} defaultValue={values.name} placeholder="Dubai villa designers" dir="auto" />}</Field>
          <Field label="Segment" name="segmentId">{(c) => (
            <NativeSelect {...c} defaultValue={values.segmentId}><option value="">Choose a segment</option>{segments.map((s) => <option key={s.id} value={s.id}>{s.name} ({count(s.keywords, "keyword")})</option>)}</NativeSelect>
          )}</Field>
        </div>
        <CheckboxGroup legend="Languages" name="languages" selected={values.languages} options={[{ value: "en", label: "English" }, { value: "ar", label: "Arabic" }]} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Extra keywords" name="extraKeywords" optional hint="One per line. Searched before the segment's own keywords.">{(c) => <Textarea {...c} rows={3} dir="auto" defaultValue={values.extraKeywords} />}</Field>
          <Field label="Excluded keywords" name="excludedKeywords" optional hint="One per line. Added to the segment's exclusions.">{(c) => <Textarea {...c} rows={3} dir="auto" defaultValue={values.excludedKeywords} />}</Field>
        </div>
      </Panel>
      <Panel className="grid gap-4 p-4">
        <h2 className="text-base font-semibold">Where to look</h2>
        <CheckboxGroup legend="Emirates" name="emirates" selected={values.emirates} options={EMIRATES.map((e) => ({ value: e, label: EMIRATE_NAMES[e].en }))} hint="Country is the United Arab Emirates." />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="City" name="city" optional>{(c) => <Input {...c} defaultValue={values.city} placeholder="Al Ain" dir="auto" />}</Field>
          <Field label="District" name="district" optional>{(c) => <Input {...c} defaultValue={values.district} placeholder="Al Quoz" dir="auto" />}</Field>
        </div>
      </Panel>
      <Panel className="grid gap-4 p-4">
        <h2 className="text-base font-semibold">Limits</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Searches per run" name="maxQueries" hint={`Uses up to ${count(credits, "credit")} per run. Later runs continue with the next searches.`}>{(c) => <Input {...c} type="number" min={1} max={100} value={searches} onChange={(e) => setSearches(e.target.value)} />}</Field>
          <Field label="Search depth" name="researchDepth" hint="Advanced finds more relevant pages and costs twice as much.">{(c) => (
            <NativeSelect {...c} value={depth} onChange={(e) => setDepth(e.target.value as SearchDepth)}><option value="basic">Basic, 1 credit per search</option><option value="advanced">Advanced, 2 credits per search</option></NativeSelect>
          )}</Field>
          <Field label="Maximum companies per run" name="maxResults" hint="Includes results waiting for review.">{(c) => <Input {...c} type="number" min={1} max={500} defaultValue={values.maxResults} />}</Field>
          <Field label="Daily budget in credits" name="dailyCreditBudget" hint="The organisation's own limits also apply.">{(c) => <Input {...c} type="number" min={1} max={10000} defaultValue={values.dailyCreditBudget} />}</Field>
        </div>
      </Panel>
      <Panel className="grid gap-4 p-4 sm:grid-cols-2">
        <h2 className="text-base font-semibold sm:col-span-2">Schedule and ownership</h2>
        <Field label="Frequency" name="frequency" hint="Scheduled runs start at about 07:00 UAE time.">{(c) => <NativeSelect {...c} defaultValue={values.frequency}>{Object.entries(FREQUENCY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</NativeSelect>}</Field>
        <Field label="Salesperson" name="assignedTo" optional hint="New companies from this campaign are assigned to them.">{(c) => (
          <NativeSelect {...c} defaultValue={values.assignedTo}><option value="">Nobody, leave unassigned</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</NativeSelect>
        )}</Field>
        {canAssignOthers ? null : <p className="text-muted-foreground sm:col-span-2">You can assign campaigns to yourself. Managers can assign them to anyone.</p>}
      </Panel>
      <SubmitButton className="justify-self-start">{id ? "Save campaign" : "Create campaign"}</SubmitButton>
    </ActionForm>
  );
}
