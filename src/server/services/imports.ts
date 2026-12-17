import { createHash } from "node:crypto";
import { z } from "zod";
import { CSV_FIELDS, CsvError, MAX_CSV_BYTES, MAX_URLS, parseCsv, readImportRow, readUrlLines, suggestMapping, type CsvField, type ImportFields } from "@/domain/discovery/csv";
import { authorise, type Actor } from "@/server/auth/permissions";
import { withUser } from "@/server/db/client";
import { AppError } from "@/server/errors";
import { audit } from "@/server/repositories/audit";
import { insertJob } from "@/server/repositories/jobs";
import { importRunConfigSchema, markDispatched } from "./runs";

const source = {
  segmentId: z.uuid().nullable(),
  sourceNote: z.string().trim().min(3, "Say where this data came from").max(300),
};
export const urlImportInput = z.object({ ...source, urls: z.string().min(1, "Enter at least one website").max(100_000) });

const column = z.number().int().min(0).max(500);
export const csvImportInput = z.object({
  ...source,
  mapping: z.partialRecord(z.enum(Object.keys(CSV_FIELDS) as [CsvField, ...CsvField[]]), column),
  licenceNote: z.string().trim().max(300).transform((v) => v || null),
  issuer: z.string().trim().max(100).transform((v) => v || null),
  exportAllowed: z.boolean(),
  lawfulUseConfirmed: z.literal(true, "Confirm that you may use this data"),
});

async function readFile(file: File): Promise<ReturnType<typeof parseCsv>> {
  if (file.size > MAX_CSV_BYTES) throw new AppError("invalid", "The file is larger than 2 MB. Split it and import the parts.");
  const bytes = await file.arrayBuffer();
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new AppError("invalid", "The file is not saved as UTF-8, so Arabic names would be damaged. Export it as \"CSV UTF-8\" and try again.");
  }
  try {
    return parseCsv(text);
  } catch (error) {
    if (error instanceof CsvError) throw new AppError("invalid", error.message);
    throw error;
  }
}

export async function previewCsv(actor: Actor, file: File) {
  authorise(actor, "imports.create");
  const { headers, rows } = await readFile(file);
  return { headers, sample: rows.slice(0, 5).map((r) => r.map((c) => c.slice(0, 120))), rowCount: rows.length, mapping: suggestMapping(headers) };
}

interface Row {
  fields: ImportFields;
  title: string | null;
  notes: string[];
  error: string | null;
}

async function createImport(actor: Actor, kind: "csv_import" | "url_import", input: { segmentId: string | null; sourceNote: string }, config: z.infer<typeof importRunConfigSchema>, rows: Row[]) {
  authorise(actor, "imports.create");
  const fingerprint = createHash("sha256").update(JSON.stringify([kind, rows.map((r) => r.fields)])).digest("hex");
  const created = await withUser(actor, async (tx) => {
    const running = await tx.selectFrom("discovery_runs").select("id").where("organisation_id", "=", actor.organisationId)
      .where("fingerprint", "=", fingerprint).where("status", "in", ["queued", "running"]).executeTakeFirst();
    if (running) throw new AppError("conflict", "The same import is already running.");
    const run = await tx.insertInto("discovery_runs").values({
      organisation_id: actor.organisationId, segment_id: input.segmentId, kind, fingerprint, config: JSON.stringify(config),
      source_note: input.sourceNote, requested_by: actor.userId,
    }).returning("id").executeTakeFirstOrThrow();
    for (let start = 0; start < rows.length; start += 500) {
      await tx.insertInto("discovery_results").values(rows.slice(start, start + 500).map((row, i) => ({
        organisation_id: actor.organisationId, run_id: run.id, position: start + i, title: row.title, url: row.fields.website, domain: row.fields.domain,
        fields: JSON.stringify(row.fields), reasons: row.error ? [row.error, ...row.notes] : row.notes,
      }))).execute();
    }
    const job = await insertJob(tx, { organisationId: actor.organisationId, type: "discovery.import", runId: run.id, idempotencyKey: run.id, createdBy: actor.userId, progressTotal: rows.length });
    await audit(tx, {
      organisationId: actor.organisationId, actorId: actor.userId, action: `${kind}.start`, entityType: "discovery_run", entityId: run.id,
      details: { rows: rows.length, sourceNote: input.sourceNote, licenceNote: config.licenceNote, exportAllowed: config.exportAllowed, lawfulUseConfirmed: kind === "csv_import" },
    });
    return { runId: run.id, job };
  });
  await markDispatched(actor, created.job);
  return created.runId;
}

export async function startCsvImport(actor: Actor, file: File, input: z.infer<typeof csvImportInput>): Promise<string> {
  if (input.mapping.name === undefined && input.mapping.website === undefined) throw new AppError("invalid", "Choose a column for the company name or the website.");
  if (input.mapping.licensedId !== undefined && !input.issuer) throw new AppError("invalid", "Name the provider that issued the record IDs.");
  const { rows } = await readFile(file);
  const parsed = rows.map((row) => {
    const { fields, notes, error } = readImportRow(row, input.mapping);
    return { fields, notes, error, title: fields.name ?? fields.domain };
  });
  return createImport(actor, "csv_import", input, { licenceNote: input.licenceNote, exportAllowed: input.exportAllowed, issuer: input.issuer, fileName: file.name.slice(0, 200) }, parsed);
}

export async function startUrlImport(actor: Actor, input: z.infer<typeof urlImportInput>): Promise<string> {
  const lines = readUrlLines(input.urls);
  if (!lines.length) throw new AppError("invalid", "Enter at least one website.");
  if (lines.length > MAX_URLS) throw new AppError("invalid", `Enter up to ${MAX_URLS} websites at a time.`);
  if (lines.every((l) => l.error)) throw new AppError("invalid", `None of these can be imported. ${lines[0]!.error}.`);
  return createImport(actor, "url_import", input, { licenceNote: null, exportAllowed: false, issuer: null, fileName: null },
    lines.map((l) => ({ fields: l.fields, notes: [], error: l.error, title: l.error ? l.input : (l.fields.name ?? l.fields.domain) })));
}
