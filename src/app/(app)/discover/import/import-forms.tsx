"use client";

import { useState } from "react";
import { importCsvAction, importUrlsAction, previewCsvAction } from "@/app/actions/discovery";
import { ActionForm, CheckField, Field, SubmitButton } from "@/components/app/form";
import { Panel, Table, TableWrap, Td, Th } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { count } from "@/lib/format";
import type { CsvField } from "@/domain/discovery/csv";

type Segments = { id: string; name: string }[];

const FIELDS: Record<CsvField, string> = {
  name: "Company name", website: "Website", phone: "Company phone", email: "Company email", emirate: "Emirate", city: "City", district: "District",
  address: "Address", description: "Description", licensedId: "Provider record ID",
};

const SegmentField = ({ segments }: { segments: Segments }) => (
  <Field label="Segment" name="segmentId" optional>{(c) => <NativeSelect {...c} defaultValue=""><option value="">None</option>{segments.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</NativeSelect>}</Field>
);

export function UrlImport({ segments }: { segments: Segments }) {
  return (
    <ActionForm action={importUrlsAction} className="grid max-w-2xl gap-4">
      <Field label="Company websites" name="urls" hint="One per line, up to 200. Add a comma and the company name if you know it.">
        {(c) => <Textarea {...c} rows={8} className="max-h-96 min-h-40" placeholder={"example-interiors.ae\nhttps://example-contracting.com, Example Contracting LLC"} />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Where did these come from?" name="sourceNote">{(c) => <Input {...c} placeholder="Exhibition list, June" dir="auto" />}</Field>
        <SegmentField segments={segments} />
      </div>
      <SubmitButton pendingText="Starting…" className="justify-self-start">Import websites</SubmitButton>
    </ActionForm>
  );
}

interface Preview { headers: string[]; sample: string[][]; rowCount: number; mapping: Partial<Record<CsvField, number>> }

export function CsvImport({ segments }: { segments: Segments }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [idMapped, setIdMapped] = useState(false);

  if (!file || !preview) {
    return (
      <ActionForm className="grid max-w-2xl gap-4" action={async (form) => {
        const result = await previewCsvAction(form);
        if (!result.ok) return result;
        setFile(form.get("file") as File);
        setPreview(result.data);
        setIdMapped(result.data.mapping.licensedId !== undefined);
        return { ok: true, data: undefined };
      }}>
        <Field label="CSV file" name="file" hint="Up to 5,000 rows and 2 MB, saved as UTF-8, with a header row.">{(c) => <Input {...c} type="file" accept=".csv,text/csv" className="h-auto py-1.5 max-md:h-auto" />}</Field>
        <SubmitButton pendingText="Reading…" className="justify-self-start">Continue</SubmitButton>
      </ActionForm>
    );
  }
  return (
    <ActionForm className="grid gap-5" action={(form) => {
      form.set("file", file);
      return importCsvAction(form);
    }}>
      <p><bdi className="font-medium">{file.name}</bdi>, {count(preview.rowCount, "row")}. <Button type="button" variant="link" className="h-auto p-0 max-md:h-auto" onClick={() => setPreview(null)}>Choose another file</Button></p>
      <TableWrap label="First rows of the file"><Table>
        <thead><tr>{preview.headers.map((h, i) => <Th key={i}><bdi>{h}</bdi></Th>)}</tr></thead>
        <tbody>{preview.sample.map((r, i) => <tr key={i}>{preview.headers.map((_, j) => <Td key={j} className="max-w-60 truncate"><bdi>{r[j]}</bdi></Td>)}</tr>)}</tbody>
      </Table></TableWrap>
      <Panel className="p-4">
        <h2 className="text-base font-semibold">Match columns</h2>
        <p className="mb-3 text-muted-foreground">Choose a name or a website at least. Columns you do not match are discarded, so leave out anything about individual people.</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{(Object.keys(FIELDS) as CsvField[]).map((f) => (
          <Field key={f} label={FIELDS[f]} name={`map.${f}`}>{(c) => (
            <NativeSelect {...c} defaultValue={preview.mapping[f] ?? ""} onChange={f === "licensedId" ? (e) => setIdMapped(e.target.value !== "") : undefined}><option value="">Not in this file</option>{preview.headers.map((h, i) => <option key={i} value={i}>{h}</option>)}</NativeSelect>
          )}</Field>
        ))}</div>
      </Panel>
      <Panel className="grid gap-4 p-4">
        <h2 className="text-base font-semibold">Source</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Where did this data come from?" name="sourceNote">{(c) => <Input {...c} placeholder="Licensed directory, exhibition list" dir="auto" />}</Field>
          <SegmentField segments={segments} />
          <Field label="Licence terms" name="licenceNote" optional hint="Anything that limits how long or where you may use it.">{(c) => <Input {...c} dir="auto" />}</Field>
          {idMapped ? <Field label="Provider that issued the record IDs" name="issuer" hint="Use the same name each time, so records match.">{(c) => <Input {...c} />}</Field> : null}
        </div>
        <CheckField name="exportAllowed" label="The licence allows this data to be exported" />
        <CheckField name="lawfulUseConfirmed" label="I confirm that Nasaq obtained this data lawfully and may use it for sales research" hint="This is recorded in the audit log with your name." />
      </Panel>
      <SubmitButton pendingText="Starting…" className="justify-self-start">Import {count(preview.rowCount, "row")}</SubmitButton>
    </ActionForm>
  );
}
