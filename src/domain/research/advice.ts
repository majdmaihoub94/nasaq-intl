import { z } from "zod";
import { westernDigits } from "./evidence";

export const SERVICE_KEYS = ["smart_home", "building_automation", "energy", "cinema", "security", "networking", "installation"] as const;
/** In step with NASAQ_SERVICES. Short keys, because capital letters in an answer are not guaranteed. */
export const SERVICE_NAMES: Record<(typeof SERVICE_KEYS)[number], string> = {
  smart_home: "Smart home automation", building_automation: "Building automation", energy: "Energy management", cinema: "Home cinema and entertainment",
  security: "Security and access control", networking: "Networking and infrastructure", installation: "Installation, commissioning and maintenance",
};

const point = z.object({ text: z.string(), evidence: z.array(z.number().int()) });
const objection = z.object({ objection: z.string(), response: z.string() });
export const adviceSchema = z.object({
  angle: z.array(point).describe("The reason to approach now, in one or two lines"),
  summary: z.array(point).describe("Where the company stands today"),
  signals: z.array(point).describe("Recent public activity, newest first"),
  relevance: z.array(point),
  services: z.array(z.object({ service: z.enum(SERVICE_KEYS), reason: z.string(), evidence: z.array(z.number().int()) })),
  approach: z.array(point).describe("Who to contact first and why"),
  offer: z.array(point).describe("What the salesperson should offer"),
  nextAction: z.string(),
  objections: z.array(objection).describe("The objections this company is likely to raise, each with a reply"),
  risks: z.array(z.string()).describe("Risks, and what the evidence does not show"),
  questions: z.array(z.string()).describe("Questions to ask, including anything assumed"),
});
export type Advice = z.infer<typeof adviceSchema>;

const storedPoint = z.object({ text: z.string(), evidence: z.array(z.string()) });
/** What is saved. Points refer to evidence rows by id. Advice written before angle and signals existed has neither. */
export const intelligenceSchema = z.object({
  angle: z.array(storedPoint).default([]), summary: z.array(storedPoint), signals: z.array(storedPoint).default([]), relevance: z.array(storedPoint),
  services: z.array(storedPoint.extend({ service: z.enum(SERVICE_KEYS) })),
  approach: z.array(storedPoint), offer: z.array(storedPoint),
  nextAction: z.string(), objections: z.array(z.union([z.string(), objection])), risks: z.array(z.string()), questions: z.array(z.string()),
});
export type Intelligence = z.infer<typeof intelligenceSchema>;

/** Numbers of two digits or more, web and email addresses: details a reader would act on. */
export const specifics = (text: string) => westernDigits(text).toLowerCase().match(/[^\s,;()]+@[^\s,;()]+|(?:https?:\/\/|www\.)[^\s,;()]+|\d[\d,.]*\d/g)?.map((s) => s.replace(/[.,]+$/, "").replace(/,/g, "")) ?? [];
const clean = (text: string, max = 500) => westernDigits(text).trim().replace(/\s+/g, " ").slice(0, max);

/**
 * Drops every statement that cites nothing, or that contains a figure or an
 * address its evidence does not. Advice with no facts in it needs no citation,
 * but may not introduce such details either.
 */
export function groundAdvice(advice: Advice, evidence: Map<number, { id: string; text: string }>): { intelligence: Intelligence; dropped: number } {
  let dropped = 0;
  const all = westernDigits([...evidence.values()].map((e) => e.text).join("\n")).toLowerCase().replace(/,/g, "");
  const ground = <T extends { evidence: number[] }>(item: T, text: string) => {
    const cited = [...new Set(item.evidence)].flatMap((n) => evidence.get(n) ?? []);
    const source = westernDigits(cited.map((c) => c.text).join("\n")).toLowerCase().replace(/,/g, "");
    if (!text.trim() || !cited.length || specifics(text).some((s) => !source.includes(s))) {
      dropped++;
      return null;
    }
    return { text: clean(text), evidence: cited.map((c) => c.id) };
  };
  const points = (items: z.infer<typeof point>[]) => items.slice(0, 6).flatMap((p) => ground(p, p.text) ?? []);
  const sound = (text: string) => specifics(text).every((s) => all.includes(s));
  const free = (items: string[]) => items.slice(0, 6).filter((text) => {
    const ok = text.trim() && sound(text);
    if (!ok) dropped++;
    return ok;
  }).map((t) => clean(t));
  const objections = advice.objections.slice(0, 5).filter((o) => {
    const ok = o.objection.trim() && o.response.trim() && sound(o.objection) && sound(o.response);
    if (!ok) dropped++;
    return ok;
  }).map((o) => ({ objection: clean(o.objection, 300), response: clean(o.response) }));
  const services = new Map(advice.services.flatMap((s) => {
    const grounded = ground(s, s.reason);
    return grounded ? [[s.service, { ...grounded, service: s.service }] as const] : [];
  }));
  return {
    intelligence: {
      angle: points(advice.angle).slice(0, 2), summary: points(advice.summary), signals: points(advice.signals), relevance: points(advice.relevance),
      services: [...services.values()], approach: points(advice.approach), offer: points(advice.offer),
      nextAction: free([advice.nextAction])[0] ?? "", objections, risks: free(advice.risks), questions: free(advice.questions),
    },
    dropped,
  };
}
