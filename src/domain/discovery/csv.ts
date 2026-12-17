import { parse } from "csv-parse/sync";
import { z } from "zod";
import { normaliseEmail, normalisePhone, normaliseUrl } from "../companies/normalise";
import { parseEmirate } from "../geography";

export const MAX_CSV_BYTES = 2 * 1024 * 1024;
export const MAX_CSV_ROWS = 5000;

export const CSV_FIELDS = {
  name: "Company name",
  website: "Website",
  phone: "Company phone",
  email: "Company email",
  emirate: "Emirate",
  city: "City",
  district: "District",
  address: "Address",
  description: "Description",
  licensedId: "Provider record ID",
} as const;
export type CsvField = keyof typeof CSV_FIELDS;

export class CsvError extends Error {}

export function parseCsv(text: string): { headers: string[]; rows: string[][] } {
  if (text.includes("\u0000")) throw new CsvError("This is not a text file. Export it as CSV and try again.");
  let records: string[][];
  try {
    const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
    const delimiter = [",", ";", "\t"].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0]!;
    records = parse(text, { bom: true, delimiter, relax_column_count: true, skip_empty_lines: true, trim: true, max_record_size: 100_000 });
  } catch (error) {
    throw new CsvError(`The file could not be read: ${(error as Error).message}`);
  }
  const [headers, ...rows] = records;
  if (!headers?.some(Boolean)) throw new CsvError("The file has no header row.");
  const filled = rows.filter((r) => r.some(Boolean));
  if (!filled.length) throw new CsvError("The file has a header but no rows.");
  if (filled.length > MAX_CSV_ROWS) throw new CsvError(`The file has ${filled.length.toLocaleString("en")} rows. The limit is ${MAX_CSV_ROWS.toLocaleString("en")}.`);
  return { headers: headers.map((h, i) => h || `Column ${i + 1}`), rows: filled };
}

const GUESSES: [CsvField, RegExp][] = [
  ["licensedId", /^(record|provider|source|external)[ _-]?id$/i],
  ["website", /web|url|domain|site/i],
  ["email", /e-?mail/i],
  ["phone", /phone|tel|mobile/i],
  ["emirate", /emirate|state|region/i],
  ["city", /city|town/i],
  ["district", /district|area|community/i],
  ["address", /address|street/i],
  ["description", /description|about|activity|activities/i],
  ["name", /company|business|organi[sz]ation|^name$|trade name/i],
];

/** Suggests a mapping. Columns that look like a person's details are left out. */
export function suggestMapping(headers: string[]): Partial<Record<CsvField, number>> {
  const mapping: Partial<Record<CsvField, number>> = {};
  headers.forEach((header, index) => {
    if (/contact|person|first|last|surname|owner|manager|job|title/i.test(header)) return;
    const hit = GUESSES.find(([field, pattern]) => mapping[field] === undefined && pattern.test(header));
    if (hit) mapping[hit[0]] = index;
  });
  return mapping;
}

const ROLE_MAILBOX = /^(info|hello|contact|contactus|sales|enquir(?:y|ies)|inquir(?:y|ies)|admin|office|mail|reception|support|projects?|design|studio|marketing|procurement|purchase|tenders?|uae|dubai|abudhabi|sharjah)\d*$/;

export const importFieldsSchema = z.object({
  name: z.string().nullable(),
  website: z.string().nullable(),
  domain: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  emirate: z.enum(["dubai", "abu_dhabi", "sharjah", "ajman", "ras_al_khaimah", "fujairah", "umm_al_quwain"]).nullable(),
  city: z.string().nullable(),
  district: z.string().nullable(),
  address: z.string().nullable(),
  description: z.string().nullable(),
  licensedId: z.string().nullable(),
});
export type ImportFields = z.infer<typeof importFieldsSchema>;

/** Keeps only mapped, valid values. Anything dropped is reported, not guessed. */
export function readImportRow(row: string[], mapping: Partial<Record<CsvField, number>>): { fields: ImportFields; notes: string[]; error: string | null } {
  const cell = (field: CsvField, max: number) => {
    const index = mapping[field];
    const value = index === undefined ? "" : (row[index] ?? "").replace(/\s+/g, " ").trim();
    return value ? value.slice(0, max) : null;
  };
  const notes: string[] = [];
  const website = cell("website", 2048);
  const link = website ? normaliseUrl(website) : null;
  if (website && !link) notes.push("Website is not valid and was left out");
  if (link?.isSharedPlatform) notes.push("Website is a social or shared page, so it was left out");
  const phoneText = cell("phone", 60);
  const phone = phoneText ? normalisePhone(phoneText) : null;
  if (phoneText && !phone) notes.push("Phone is not valid and was left out");
  const emailText = cell("email", 254);
  let email = emailText ? normaliseEmail(emailText) : null;
  if (emailText && !email) notes.push("Email is not valid and was left out");
  if (email && !ROLE_MAILBOX.test(email.split("@")[0]!)) {
    email = null;
    notes.push("Email looks personal and was not stored");
  }
  const emirateText = cell("emirate", 60);
  const emirate = emirateText ? parseEmirate(emirateText) : null;
  if (emirateText && !emirate) notes.push("Emirate was not recognised and was left out");
  const fields: ImportFields = {
    name: cell("name", 200), website: link?.domain ? link.url : null, domain: link?.domain ?? null, phone, email, emirate,
    city: cell("city", 80), district: cell("district", 80), address: cell("address", 300),
    description: cell("description", 1000), licensedId: cell("licensedId", 200),
  };
  const error = fields.name || fields.domain ? null : "Needs a company name or a valid website";
  return { fields, notes, error };
}

export const MAX_URLS = 200;

/** One company per line: a URL, optionally followed by a comma and the name. */
export function readUrlLines(text: string): { fields: ImportFields; input: string; error: string | null }[] {
  const seen = new Set<string>();
  const out: { fields: ImportFields; input: string; error: string | null }[] = [];
  for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const comma = line.indexOf(",");
    const address = (comma === -1 ? line : line.slice(0, comma)).trim();
    const name = comma === -1 ? null : line.slice(comma + 1).trim().slice(0, 200) || null;
    const link = normaliseUrl(address);
    const error = !link ? "Not a valid public web address" : !link.domain ? "Social or shared platform, not a company website" : null;
    if (link?.domain) {
      if (seen.has(link.domain)) continue;
      seen.add(link.domain);
    }
    out.push({
      input: line.slice(0, 300), error,
      fields: { name: error ? null : name, website: error ? null : link!.url, domain: link?.domain ?? null, phone: null, email: null, emirate: null, city: null, district: null, address: null, description: null, licensedId: null },
    });
  }
  return out;
}
