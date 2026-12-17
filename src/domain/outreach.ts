import { z } from "zod";
import { specifics } from "./research/advice";
import type { Stage } from "./pipeline";

/** Rules for approaching people. Pure. Engineering choices, not legal advice: see docs/COMPLIANCE.md. */

export const CHANNELS = ["email", "phone", "linkedin", "whatsapp", "in_person"] as const;
export type Channel = (typeof CHANNELS)[number];

/** Published summaries of Cabinet Resolution 56 of 2024 allow calls from 09:00 to 18:00, UAE time. */
export const CALLING_HOURS = { from: 9, to: 18 } as const;
const hour = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dubai", hour: "numeric", minute: "numeric", hourCycle: "h23" });

export function callingAllowed(now: Date): boolean {
  const parts = hour.formatToParts(now);
  const h = Number(parts.find((p) => p.type === "hour")!.value);
  return h >= CALLING_HOURS.from && h < CALLING_HOURS.to;
}
export const CALLING_RULE = `Calls are allowed from ${String(CALLING_HOURS.from).padStart(2, "0")}:00 to ${CALLING_HOURS.to}:00, UAE time.`;

export const OUTCOMES = {
  sent: "Sent", no_answer: "No answer", spoke: "Spoke to them", replied: "They replied", meeting_booked: "Meeting booked",
  not_interested: "Not interested", asked_no_contact: "Asked not to be contacted", bounced: "Email bounced",
} as const;
export type Outcome = keyof typeof OUTCOMES;
export const OUTCOMES_BY_CHANNEL: Record<Channel, readonly Outcome[]> = {
  email: ["sent", "replied", "meeting_booked", "not_interested", "asked_no_contact", "bounced"],
  phone: ["no_answer", "spoke", "meeting_booked", "not_interested", "asked_no_contact"],
  linkedin: ["sent", "replied", "meeting_booked", "not_interested", "asked_no_contact"],
  whatsapp: ["sent", "replied", "meeting_booked", "not_interested", "asked_no_contact"],
  in_person: ["spoke", "meeting_booked", "not_interested", "asked_no_contact"],
};

/** Where an outcome puts the company. Only forward moves are applied. */
export const OUTCOME_STAGE: Partial<Record<Outcome, Stage>> = {
  sent: "contacted", no_answer: "contacted", spoke: "responded", replied: "responded", meeting_booked: "meeting_scheduled",
};

export interface Recipient {
  email: string | null;
  emailStatus: "verified" | "unverified" | "invalid" | "unknown";
  phone: string | null;
  linkedinUrl: string | null;
  lawfulBasis: "not_assessed" | "legitimate_interest" | "consent" | "existing_relationship";
}

/**
 * Everything that stops a message to this person on this channel, in words a
 * salesperson can act on. Suppression is checked separately, in the database.
 */
export function obstacles(channel: Channel, contact: Recipient | null): string[] {
  if (!contact) return channel === "email" || channel === "phone" || channel === "linkedin" ? ["Choose a contact for this channel."] : [];
  const found: string[] = [];
  if (contact.lawfulBasis === "not_assessed") found.push("Record the lawful basis for contacting this person first.");
  if (channel === "email" && !contact.email) found.push("This contact has no email address.");
  if (channel === "email" && contact.emailStatus === "invalid") found.push("This email address does not exist, according to the verifier.");
  if ((channel === "phone" || channel === "whatsapp") && !contact.phone) found.push("This contact has no phone number.");
  if (channel === "linkedin" && !contact.linkedinUrl) found.push("Add this contact's LinkedIn profile first.");
  return found;
}

export const mailtoHref = (to: string, subject: string | null, body: string) =>
  `mailto:${encodeURIComponent(to).replace(/%40/g, "@")}?${new URLSearchParams({ ...(subject ? { subject } : {}), body }).toString().replace(/\+/g, "%20")}`;

/** What Claude returns for a draft. */
export const draftSchema = z.object({
  subject: z.string().describe("Empty unless the channel is email"),
  body: z.string(),
  evidence: z.array(z.number().int()).describe("Numbers of the evidence the message relies on"),
});
export type Draft = z.infer<typeof draftSchema>;

const MAX_BODY = { email: 2500, phone: 2500, linkedin: 1200, whatsapp: 1000, in_person: 2500 } as const;

/**
 * Keeps a draft only if every figure, address and link in it comes from the
 * evidence it cites or from the details it was given. Returns the reason
 * when it does not.
 */
export function groundDraft(draft: Draft, channel: Channel, evidence: Map<number, { id: string; text: string }>, given: string): { subject: string | null; body: string; evidence: string[] } | { problem: string } {
  const cited = [...new Set(draft.evidence)].flatMap((n) => evidence.get(n) ?? []);
  const source = [given, ...cited.map((c) => c.text)].join("\n").toLowerCase().replace(/,/g, "");
  const subject = channel === "email" ? draft.subject.trim().replace(/\s+/g, " ").slice(0, 200) : "";
  const body = draft.body.trim().replace(/\n{3,}/g, "\n\n").slice(0, MAX_BODY[channel]);
  if (!body) return { problem: "Claude returned an empty message." };
  if (channel === "email" && !subject) return { problem: "Claude returned an email without a subject." };
  const unsupported = specifics(`${subject}\n${body}`).filter((s) => !source.includes(s));
  if (unsupported.length) return { problem: `The draft mentioned details that the evidence does not contain (${unsupported.slice(0, 3).join(", ")}), so it was not kept.` };
  return { subject: subject || null, body, evidence: cited.map((c) => c.id) };
}
