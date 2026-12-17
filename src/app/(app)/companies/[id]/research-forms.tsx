"use client";

import { useState } from "react";
import { addEvidenceAction } from "@/app/actions/research";
import { ActionForm, Field, SubmitButton } from "@/components/app/form";
import { useT } from "@/components/app/i18n";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { PROJECT_STAGE_LABELS, STRENGTH_LABELS } from "@/domain/labels";

const PROJECTS = ["project", "procurement", "portfolio"];
const FACTS = ["person", "note"];

export function AddEvidence({ id, kinds }: { id: string; kinds: { value: string; label: string }[] }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState(kinds[0]!.value);
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline" size="sm">{t("Add evidence")}</Button></DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>{t("Add evidence")}</DialogTitle><DialogDescription>{t("Record what you know first-hand. It is marked as verified by you and the score is updated.")}</DialogDescription></DialogHeader>
        <ActionForm action={addEvidenceAction.bind(null, id)} success={t("Evidence added")} onSuccess={() => setOpen(false)} className="grid gap-3">
          <Field label={t("What it shows")} name="kind">{(c) => <NativeSelect {...c} value={kind} onChange={(e) => setKind(e.target.value)}>{kinds.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</NativeSelect>}</Field>
          <Field label={t("Details")} name="value">{(c) => <Textarea {...c} rows={2} dir="auto" maxLength={500} />}</Field>
          <div className="grid gap-3 sm:grid-cols-2">
            {FACTS.includes(kind) ? null : <Field label={t("Effect")} name="strength">{(c) => <NativeSelect {...c} defaultValue="strong">{Object.entries(STRENGTH_LABELS).map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}</NativeSelect>}</Field>}
            {PROJECTS.includes(kind) ? <Field label={t("Project stage")} name="projectStage">{(c) => <NativeSelect {...c} defaultValue="unknown">{Object.entries(PROJECT_STAGE_LABELS).map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}</NativeSelect>}</Field> : null}
            <Field label={t("Date")} name="statedOn" optional hint={PROJECTS.includes(kind) ? t("Undated projects count for half.") : undefined}>{(c) => <Input {...c} type="date" />}</Field>
          </div>
          <Field label={t("How you know")} name="sourceNote" hint={t("For example, a phone call on Monday.")}>{(c) => <Input {...c} dir="auto" maxLength={300} />}</Field>
          <Field label={t("Web address")} name="sourceUrl" optional>{(c) => <Input {...c} inputMode="url" dir="ltr" />}</Field>
          <SubmitButton className="justify-self-end">{t("Add evidence")}</SubmitButton>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
