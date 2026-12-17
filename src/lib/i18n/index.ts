/**
 * Translation. English is written in the code and is the key; Arabic lives in `ar.ts`.
 * A text with no Arabic entry is shown in English, and a unit test lists any that are missing.
 * Data from providers, websites and people is never translated.
 */
import { AR, AR_COUNTS } from "./ar";

export type Locale = "en" | "ar";
export const LOCALE_COOKIE = "nasaq_locale";
export const isLocale = (value: unknown): value is Locale => value === "en" || value === "ar";
export const direction = (locale: Locale): "rtl" | "ltr" => (locale === "ar" ? "rtl" : "ltr");

export type Vars = Record<string, string | number | null | undefined>;

const ZONE = "Asia/Dubai";
// Arabic keeps Western digits, as UAE business writing usually does.
const tag = (locale: Locale) => (locale === "ar" ? "ar-AE-u-nu-latn" : "en-GB");
const numbers = { en: new Intl.NumberFormat("en"), ar: new Intl.NumberFormat("ar-AE-u-nu-latn") };

const fill = (locale: Locale, text: string, vars?: Vars) =>
  vars ? text.replace(/\{(\w+)\}/g, (all, key: string) => {
    const value = vars[key];
    return value === undefined || value === null ? all : typeof value === "number" ? numbers[locale].format(value) : value;
  }) : text;

/** Keys with placeholders, as patterns, for messages that arrive already filled in, such as server errors. */
// A key whose Arabic is the same as its English, such as "{channel}: {outcome}", would match any message with a colon, so it is left out.
const patterns = Object.keys(AR).filter((k) => k.includes("{") && !k.includes("|") && AR[k] !== k).map((key) => {
  const names: string[] = [];
  const source = key.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\\?\{(\w+)\\?\}/g, (_, name: string) => (names.push(name), "\u0000"));
  // Only a word filled in at the very end, such as a reason, may run across sentences, so "{n} people were revealed." does not swallow the sentence before it.
  const re = source.replace(/\u0000/g, (_, at: number) => (at > 0 && at === source.length - 1 ? "(.+?)" : "((?:(?![.?!]\\s).)+?)"));
  return { key, names, re: new RegExp(`^${re}$`), fixed: key.replace(/\{\w+\}/g, "").length };
}).sort((a, b) => b.fixed - a.fixed); // The most specific pattern wins.

export function translate(locale: Locale, text: string, vars?: Vars): string {
  return fill(locale, locale === "ar" ? (AR[text] ?? text) : text, vars);
}

/** Translates a finished sentence, such as an error from the server, by matching it against the catalogue. */
export function translateMessage(locale: Locale, message: string): string {
  if (locale === "en" || !message) return message;
  return whole(message) ?? bySentence(message) ?? message;
}

/** A word filled into a message, such as a stage or a channel, is translated when the catalogue has it. */
const lower = new Map(Object.keys(AR).map((k) => [k.toLowerCase(), k]));
const part = (value: string) => AR[value] ?? AR[lower.get(value.toLowerCase()) ?? ""] ?? value;

function whole(message: string): string | null {
  if (AR[message]) return AR[message];
  // The catalogue may hold the sentence with or without its full stop; the message keeps its own.
  if (message.endsWith(".") && AR[message.slice(0, -1)]) return `${AR[message.slice(0, -1)]}.`;
  if (!message.endsWith(".") && AR[`${message}.`]) return AR[`${message}.`]!.replace(/\.$/, "");
  for (const p of patterns) {
    const m = p.re.exec(message);
    if (m) return fill("ar", AR[p.key]!, Object.fromEntries(p.names.map((name, i) => [name, part(m[i + 1]!)])));
  }
  return null;
}

/** Messages joined from several sentences, such as "Research is not configured. Set …", are translated sentence by sentence. */
function bySentence(message: string): string | null {
  const sentences = message.split(/(?<=[.?!])\s+/);
  if (sentences.length < 2) return null;
  const done = sentences.map((s) => whole(s));
  return done.some(Boolean) ? done.map((d, i) => d ?? sentences[i]).join(" ") : null;
}

const plural = new Intl.PluralRules("ar");
/** "3 companies" in English; in Arabic the noun takes the form its number needs: شركة واحدة، شركتان، 3 شركات، 11 شركة. */
export function countIn(locale: Locale, n: number, one: string, many = `${one}s`): string {
  if (locale === "ar") {
    const forms = AR_COUNTS[one];
    if (forms) return fill(locale, forms[plural.select(n) as keyof typeof forms] ?? forms.other, { n });
  }
  return `${numbers.en.format(n)} ${n === 1 ? one : many}`;
}

export type Translator = ((text: string, vars?: Vars) => string) & {
  locale: Locale;
  /** For a word whose Arabic depends on where it stands, such as "Done" on a button and as a status. The catalogue key is "text|context". */
  in: (context: string, text: string, vars?: Vars) => string;
  dir: "ltr" | "rtl";
  count: (n: number, one: string, many?: string) => string;
  message: (message: string) => string;
  number: (n: number) => string;
  /** Joins a short list with the comma the language uses. */
  join: (items: string[]) => string;
  date: (value: Date) => string;
  dateTime: (value: Date) => string;
  day: (value: Date) => string;
  usd: (value: number) => string;
};

export function translator(locale: Locale): Translator {
  const date = new Intl.DateTimeFormat(tag(locale), { timeZone: ZONE, day: "numeric", month: "short", year: "numeric" });
  const dateTime = new Intl.DateTimeFormat(tag(locale), { timeZone: ZONE, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const day = new Intl.DateTimeFormat(tag(locale), { timeZone: ZONE, weekday: "long", day: "numeric", month: "long" });
  // In Arabic the amount reads "0.15 دولار أمريكي": a "US$" sign turns around in right-to-left text.
  const usd = new Intl.NumberFormat(locale === "ar" ? "ar-AE-u-nu-latn" : "en-US", { style: "currency", currency: "USD", currencyDisplay: locale === "ar" ? "name" : "symbol", minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return Object.assign((text: string, vars?: Vars) => translate(locale, text, vars), {
    locale, dir: direction(locale),
    in: (context: string, text: string, vars?: Vars) => fill(locale, locale === "ar" ? (AR[`${text}|${context}`] ?? AR[text] ?? text) : text, vars),
    count: (n: number, one: string, many?: string) => countIn(locale, n, one, many),
    message: (message: string) => translateMessage(locale, message),
    number: (n: number) => numbers[locale].format(n),
    join: (items: string[]) => items.join(locale === "ar" ? "، " : ", "),
    date: (value: Date) => date.format(value),
    dateTime: (value: Date) => dateTime.format(value),
    day: (value: Date) => day.format(value),
    usd: (value: number) => (value > 0 && value < 0.01 ? translate(locale, "under $0.01") : usd.format(value)),
  });
}
