import { z } from "zod";
import { normaliseEmail, normalisePhone } from "../companies/normalise";
import { EMIRATE_NAMES, findEmirates } from "../geography";

export const CLAIM_FIELDS = [
  "name", "description", "segment", "industry", "service", "emirate", "customer_focus", "positioning", "email", "phone", "project", "partnership",
  "person", "news", "automation_need", "automation_capability", "competing_service",
] as const;
export type ClaimField = (typeof CLAIM_FIELDS)[number];

/** What a page can support. Geography, project stage and confirmed interest are decided by the application or a person. */
export const MODEL_FACTORS = ["service_compatibility", "customer_segment", "partnership_potential", "project_portfolio", "active_project", "procurement", "recent_activity"] as const;
export const STRENGTHS = ["strong", "partial", "against"] as const;
export const PROJECT_STAGES = ["concept", "architecture", "interior_design", "technical_specification", "mep_design", "procurement", "construction", "finishing", "handover", "completed", "unknown"] as const;
export const CONFIDENCES = ["high", "medium", "low"] as const;

/**
 * Every field is required and nothing is nullable, which keeps the schema
 * within the provider's limits. An empty string or "none" means not stated.
 */
export const extractionSchema = z.object({
  claims: z.array(z.object({
    field: z.enum(CLAIM_FIELDS),
    value: z.string(),
    quote: z.string().describe("Copied exactly from the page, 5 to 40 words"),
    page: z.number().int().describe("The number of the page the quote is on"),
    confidence: z.enum(CONFIDENCES),
    factor: z.enum([...MODEL_FACTORS, "none"]),
    strength: z.enum([...STRENGTHS, "none"]),
    projectStage: z.enum(PROJECT_STAGES),
    statedDate: z.string().describe("YYYY, YYYY-MM or YYYY-MM-DD as written on the page, or empty"),
  })),
});
export type Extraction = z.infer<typeof extractionSchema>;
type RawClaim = Extraction["claims"][number];

/** "public_web" is a search excerpt from another website or social media, not the company's own site. */
export interface SourcePage { number: number; url: string; text: string; suspicious: boolean; origin?: "website" | "public_web" }
export interface VerifiedClaim {
  field: ClaimField; value: string; quote: string; url: string; origin: "website" | "public_web";
  confidence: (typeof CONFIDENCES)[number];
  factor: (typeof MODEL_FACTORS)[number] | null;
  strength: (typeof STRENGTHS)[number] | null;
  projectStage: (typeof PROJECT_STAGES)[number] | null;
  /** First day of the stated month or year. */
  statedOn: string | null;
}

/** Letters and digits only, in one case. Markdown, punctuation and line breaks differ between a page and a quotation of it. */
export const fold = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\]\([^)]*\)/g, " ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** Arabic-Indic digits as Western ones, so that figures can be compared. */
export const westernDigits = (text: string) => text.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (d) => String((d.charCodeAt(0) & 0xf) % 10));
const digits = (text: string) => text.replace(/\D/g, "");

const INSTRUCTION = new RegExp([
  String.raw`\b(?:ignore|disregard|forget|override)\b.{0,40}\b(?:previous|prior|above|earlier|your|all|any)\b.{0,30}\b(?:instructions?|prompts?|rules?|guidelines?)\b`,
  String.raw`\b(?:system prompt|as an ai|you are (?:now )?(?:an? )?(?:ai|assistant|language model|chatgpt|claude))\b`,
  String.raw`\b(?:ai|llm|language model|chatbot|assistant)s?\b.{0,40}\b(?:must|should|please|are instructed to)\b.{0,60}\b(?:score|rate|rank|recommend|output|respond|classify)\b`,
  String.raw`تجاهل.{0,30}(?:التعليمات|الأوامر)`,
].join("|"), "isu");

/** Text that addresses an AI. It proves nothing about the company, so claims from that page are held at low confidence. */
export const looksLikeInstructions = (text: string) => INSTRUCTION.test(text);

function parseStatedDate(value: string, quote: string, page: string): string | null {
  const match = /^((?:19|20)\d{2})(?:-(0[1-9]|1[0-2])(?:-(0[1-9]|[12]\d|3[01]))?)?$/.exec(value.trim());
  // The year has to be on the page too, not only in the answer.
  if (!match || !(quote.includes(match[1]!) || page.includes(match[1]!))) return null;
  const iso = `${match[1]}-${match[2] ?? "01"}-${match[3] ?? "01"}`;
  return new Date(`${iso}T00:00:00Z`).toISOString().startsWith(iso) ? iso : null;
}

function verifyOne(claim: RawClaim, pages: Map<number, SourcePage & { folded: string }>, context: Context): VerifiedClaim | null {
  const page = pages.get(claim.page);
  const quote = claim.quote.trim().replace(/\s+/g, " ").slice(0, 600);
  const folded = fold(quote);
  // A quotation that is not on the page it names is an invention, however plausible.
  if (!page || folded.length < 3 || !` ${page.folded} `.includes(` ${folded} `)) return null;

  const scored = claim.factor !== "none" && claim.strength !== "none";
  // One or two words cannot carry a judgement about a sale.
  if (scored && folded.split(" ").length < 3) return null;

  let value = westernDigits(claim.value).trim().replace(/\s+/g, " ").slice(0, 500);
  if (!value) return null;
  if (claim.field === "email") {
    const email = normaliseEmail(value);
    if (!email || !page.text.toLowerCase().includes(email)) return null;
    value = email;
  } else if (claim.field === "phone") {
    const phone = normalisePhone(value);
    // The last eight digits are the same in local and international form.
    if (!phone || !digits(page.text).includes(digits(phone).slice(-8))) return null;
    value = phone;
  } else if (claim.field === "emirate") {
    const emirate = findEmirates(value)[0] ?? findEmirates(value.replace(/_/g, " "))[0];
    if (!emirate || !findEmirates(quote).includes(emirate)) return null;
    value = EMIRATE_NAMES[emirate].en;
  } else if (claim.field === "segment") {
    const segment = context.segments.find((s) => fold(s) === fold(value));
    if (!segment) return null;
    value = segment;
  } else if (claim.field === "name" || claim.field === "person" || claim.field === "project") {
    // Names must be on the page, not only consistent with it.
    const head = fold(value.split(/[,(–—|]| - /)[0]!);
    if (!head || !page.folded.includes(head)) return null;
  }

  const aboutProject = claim.field === "project" || claim.factor === "active_project" || claim.factor === "procurement";
  const ownAddress = claim.field !== "email" || value.endsWith(`@${context.domain}`) || value.endsWith(`.${context.domain}`);
  const origin = page.origin ?? "website";
  // Someone else's account of the company, or a post nobody can tie to it for certain, is never more than medium.
  const capped = !ownAddress || origin === "public_web";
  return {
    field: claim.field, value, quote: quote.slice(0, 400), url: page.url, origin,
    confidence: page.suspicious ? "low" : !capped ? claim.confidence : claim.confidence === "high" ? "medium" : claim.confidence,
    factor: scored ? (claim.factor as VerifiedClaim["factor"]) : null,
    strength: scored ? (claim.strength as VerifiedClaim["strength"]) : null,
    projectStage: aboutProject ? claim.projectStage : null,
    statedOn: parseStatedDate(claim.statedDate, quote, page.text),
  };
}

/** Segments are the names the model was allowed to choose from. */
interface Context { domain: string; segments: string[] }
const MAX_CLAIMS = 80;

/** Keeps only what the pages actually say. Nothing the model returns is stored without passing through here. */
export function verifyClaims(extraction: Extraction, pages: SourcePage[], context: Context): { claims: VerifiedClaim[]; rejected: number } {
  const byNumber = new Map(pages.map((p) => [p.number, { ...p, folded: fold(p.text) }]));
  const claims = new Map<string, VerifiedClaim>();
  let rejected = 0;
  for (const raw of extraction.claims) {
    const claim = verifyOne(raw, byNumber, context);
    if (!claim) rejected++;
    else {
      const key = `${claim.field}|${fold(claim.value)}|${claim.factor}`;
      if (!claims.has(key) && claims.size < MAX_CLAIMS) claims.set(key, claim);
    }
  }
  return { claims: [...claims.values()], rejected };
}

/** Groups equal claims from different readings, so a person's judgement carries over. */
export const claimKey = (field: string, value: string) => `${field}|${fold(value)}`;
