import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as labels from "@/domain/labels";
import { CALLING_RULE, OUTCOMES } from "@/domain/outreach";
import { SERVICE_NAMES } from "@/domain/research/advice";
import { countIn, translate, translateMessage, translator } from "@/lib/i18n";
import { AR, AR_COUNTS } from "@/lib/i18n/ar";

const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const path = join(dir, f);
  return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(f) ? [path] : [];
});
const unescape = (s: string) => s.replace(/\\(["'`\\])/g, "$1");

/** Every fixed text the interface passes to a translator. */
function texts() {
  const found = new Map<string, string>();
  const counts = new Map<string, string>();
  for (const file of files("src")) {
    const source = readFileSync(file, "utf8");
    for (const m of source.matchAll(/\b(?:t|tr)\(\s*(?:"((?:[^"\\]|\\.)*)"|`((?:[^`\\$]|\\.)*)`)/g)) found.set(unescape(m[1] ?? m[2]!), file);
    for (const m of source.matchAll(/\bpageTitle\(\s*"([^"]+)"/g)) found.set(m[1]!, file);
    for (const m of source.matchAll(/<T(?:\s[^>]*)?>\s*(?:\{"((?:[^"\\]|\\.)*)"\}|([^<{]+?))\s*<\/T>/g)) found.set(unescape(m[1] ?? m[2]!), file);
    for (const m of source.matchAll(/\b(?:t|tr)\.in\(\s*"([^"]+)",\s*"((?:[^"\\]|\\.)*)"/g)) found.set(`${unescape(m[2]!)}|${m[1]}`, file);
    for (const m of source.matchAll(/\b(?:t|tr)\.count\([^,]+,\s*"([^"]+)"/g)) counts.set(m[1]!, file);
  }
  for (const map of Object.values(labels)) if (typeof map === "object") for (const value of Object.values(map as Record<string, unknown>)) if (typeof value === "string") found.set(value, "src/domain/labels.ts");
  for (const value of Object.values(OUTCOMES)) found.set(value, "src/domain/outreach.ts");
  for (const value of Object.values(SERVICE_NAMES)) found.set(value, "src/domain/research/advice.ts");
  found.set(CALLING_RULE, "src/domain/outreach.ts");
  return { found, counts };
}

const holes = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("Arabic", () => {
  const { found, counts } = texts();

  it("has every text the interface shows", () => {
    const missing = [...found].filter(([text]) => !(text in AR)).map(([text, file]) => `${file}: ${text}`);
    expect(missing).toEqual([]);
  });

  it("has every counted noun", () => {
    expect([...counts].filter(([one]) => !AR_COUNTS[one]).map(([one, file]) => `${file}: ${one}`)).toEqual([]);
  });

  it("keeps the same placeholders", () => {
    expect(Object.entries(AR).filter(([en, ar]) => holes(en).join() !== holes(ar).join()).map(([en]) => en)).toEqual([]);
  });

  it("writes no Latin words where Arabic is expected, apart from names and codes", () => {
    const allowed = /^(?:[A-Z][\w.]*|[A-Z_]+|CSV|URL|LinkedIn|WhatsApp|https?:\S*|\S+@\S+|\{\w+\}|[a-z]+\.[a-z./]+)$/;
    const odd = Object.entries(AR).filter(([, ar]) => ar.replace(/\{\w+\}/g, "").split(/[^A-Za-z_.@:/-]+/).some((w) => /[a-z]{3,}/.test(w) && !allowed.test(w)));
    expect(odd.map(([en, ar]) => `${en} → ${ar}`)).toEqual([]);
  });

  it("chooses the Arabic form a number needs", () => {
    expect(countIn("ar", 1, "company", "companies")).toBe("شركة واحدة");
    expect(countIn("ar", 2, "company", "companies")).toBe("شركتان");
    expect(countIn("ar", 3, "company", "companies")).toBe("3 شركات");
    expect(countIn("ar", 11, "company", "companies")).toBe("11 شركة");
    expect(countIn("en", 1, "company", "companies")).toBe("1 company");
    expect(countIn("en", 2, "company", "companies")).toBe("2 companies");
  });

  it("translates finished messages, such as server errors", () => {
    expect(translate("ar", "Today")).toBe("اليوم");
    expect(translateMessage("ar", "Check the highlighted fields.")).toBe(AR["Check the highlighted fields."]);
    expect(translateMessage("en", "Check the highlighted fields.")).toBe("Check the highlighted fields.");
    expect(translateMessage("ar", "A message nobody wrote")).toBe("A message nobody wrote");
    expect(translator("ar")("Your tasks ({count})", { count: 3 })).toBe("مهامك (3)");
  });
  it("translates messages from the server, including the words filled into them", () => {
    expect(translateMessage("ar", "Moved to Qualified")).toBe("نُقلت إلى مؤهَّلة");
    expect(translateMessage("ar", "Moved to Lost: too expensive")).toBe("نُقلت إلى مفقودة: too expensive");
    expect(translateMessage("ar", "Research is not configured. Set TAVILY_API_KEY on the web and worker services."))
      .toBe("البحث غير مُعدّ. اضبط TAVILY_API_KEY في خدمتي الويب والمعالج.");
    // A word filled in at the start does not swallow the sentence before it, and a sentence keeps its full stop.
    expect(translateMessage("ar", "Apollo: The provider's daily budget has been reached. 3 people were revealed."))
      .toBe("بُلغت الميزانية اليومية للمزوّد (مزوّد Apollo). الأشخاص الذين كُشف عنهم: 3.");
    expect(translateMessage("ar", "Not written. The provider is turned off in Settings.")).toBe("لم تُكتب. المزوّد متوقف في الإعدادات.");
    expect(translateMessage("ar", "Asked Claude to draft a linkedin message")).toBe("طلب من Claude صياغة رسالة لينكدإن");
    expect(translateMessage("ar", "Nobody: knows this")).toBe("Nobody: knows this");
    expect(translateMessage("ar", "A sentence nobody wrote.")).toBe("A sentence nobody wrote.");
    expect(translateMessage("en", "Moved to Qualified")).toBe("Moved to Qualified");
  });
});
