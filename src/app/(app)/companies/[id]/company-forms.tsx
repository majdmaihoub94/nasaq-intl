"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { assignCompaniesAction, setStageAction, updateCompanyAction } from "@/app/actions/companies";
import { ActionForm, Field, SubmitButton } from "@/components/app/form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { EMIRATE_NAMES, EMIRATES } from "@/domain/geography";
import { STAGE_LABELS } from "@/domain/labels";
import { needsReason, PIPELINE, type Stage } from "@/domain/pipeline";

export function EditCompany({ id, values, segments }: { id: string; values: Record<"name" | "website" | "phone" | "email" | "description" | "segmentId", string>; segments: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline">Edit details</Button></DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit details</DialogTitle>
          <DialogDescription>What you change is recorded as verified by you.</DialogDescription>
        </DialogHeader>
        <ActionForm action={updateCompanyAction.bind(null, id)} success="Company updated" onSuccess={() => setOpen(false)} className="grid gap-3">
          <Field label="Name" name="name">{(c) => <Input {...c} defaultValue={values.name} dir="auto" />}</Field>
          <Field label="Website" name="website" optional>{(c) => <Input {...c} defaultValue={values.website} inputMode="url" />}</Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Company phone" name="phone" optional>{(c) => <Input {...c} defaultValue={values.phone} type="tel" />}</Field>
            <Field label="Company email" name="email" optional>{(c) => <Input {...c} defaultValue={values.email} type="email" />}</Field>
            <Field label="Segment" name="segmentId" optional>{(c) => <NativeSelect {...c} defaultValue={values.segmentId}><option value="">None</option>{segments.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</NativeSelect>}</Field>
            <Field label="Add a location" name="emirate" optional>{(c) => <NativeSelect {...c} defaultValue=""><option value="">No change</option>{EMIRATES.map((e) => <option key={e} value={e}>{EMIRATE_NAMES[e].en}</option>)}</NativeSelect>}</Field>
          </div>
          <Field label="Description" name="description" optional>{(c) => <Textarea {...c} defaultValue={values.description} rows={3} dir="auto" />}</Field>
          <SubmitButton className="justify-self-end">Save changes</SubmitButton>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}

export function StageForm({ id, stage, reason }: { id: string; stage: string; reason: string }) {
  const [value, setValue] = useState(stage);
  return (
    <ActionForm action={setStageAction.bind(null, id)} success="Status updated" className="grid gap-3">
      <Field label="Status" name="stage">{(c) => (
        <NativeSelect {...c} value={value} onChange={(e) => setValue(e.target.value)}>{PIPELINE.map((s) => <option key={s} value={s}>{s === "disqualified" ? "Not suitable" : STAGE_LABELS[s]}</option>)}</NativeSelect>
      )}</Field>
      {needsReason(value as Stage) ? <Field label="Reason" name="reason">{(c) => <Input {...c} defaultValue={reason} dir="auto" />}</Field> : null}
      <SubmitButton variant="outline">Save status</SubmitButton>
    </ActionForm>
  );
}

export function AssignForm({ id, owner, members }: { id: string; owner: string; members: { id: string; name: string }[] }) {
  const [pending, start] = useTransition();
  return (
    <div className="grid gap-1 border-t pt-4">
      <label htmlFor="owner" className="font-medium">Salesperson</label>
      <NativeSelect id="owner" value={owner} disabled={pending} onChange={(e) => {
        const next = e.target.value || null;
        start(async () => {
          const result = await assignCompaniesAction([id], next).catch(() => null);
          if (result?.ok) toast.success("Salesperson updated");
          else toast.error(result?.error ?? "The server could not be reached. Try again.");
        });
      }}>
        <option value="">Unassigned</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
      </NativeSelect>
    </div>
  );
}
