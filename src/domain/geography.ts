export const EMIRATES = ["dubai", "abu_dhabi", "sharjah", "ajman", "ras_al_khaimah", "fujairah", "umm_al_quwain"] as const;
export type Emirate = (typeof EMIRATES)[number];

/** Emirates offered by default. The others remain selectable. */
export const INITIAL_COVERAGE: Emirate[] = ["dubai", "abu_dhabi", "sharjah", "ajman", "ras_al_khaimah"];

export const EMIRATE_NAMES: Record<Emirate, { en: string; ar: string; aliases: string[] }> = {
  dubai: { en: "Dubai", ar: "دبي", aliases: ["dubai", "دبي"] },
  abu_dhabi: { en: "Abu Dhabi", ar: "أبوظبي", aliases: ["abu dhabi", "abudhabi", "al ain", "أبوظبي", "أبو ظبي", "ابوظبي"] },
  sharjah: { en: "Sharjah", ar: "الشارقة", aliases: ["sharjah", "الشارقة"] },
  ajman: { en: "Ajman", ar: "عجمان", aliases: ["ajman", "عجمان"] },
  ras_al_khaimah: { en: "Ras Al Khaimah", ar: "رأس الخيمة", aliases: ["ras al khaimah", "ras al-khaimah", "رأس الخيمة", "راس الخيمة"] },
  fujairah: { en: "Fujairah", ar: "الفجيرة", aliases: ["fujairah", "الفجيرة"] },
  umm_al_quwain: { en: "Umm Al Quwain", ar: "أم القيوين", aliases: ["umm al quwain", "umm al-quwain", "أم القيوين"] },
};

const COUNTRY_TERMS = ["united arab emirates", "u.a.e", "uae", "emirates", "الإمارات", "الامارات"];

export function containsTerm(text: string, term: string): boolean {
  const escaped = term.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Arabic attaches prefixes such as "و" and "ب" to words, so only bound Latin terms.
  const pattern = /[a-z]/i.test(term) ? `(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])` : escaped;
  return new RegExp(pattern, "iu").test(text.toLowerCase());
}

export function findEmirates(text: string): Emirate[] {
  return EMIRATES.filter((e) => EMIRATE_NAMES[e].aliases.some((alias) => containsTerm(text, alias)));
}

export function mentionsUae(text: string): boolean {
  return COUNTRY_TERMS.some((t) => containsTerm(text, t)) || /(?:\+|00)971/.test(text) || findEmirates(text).length > 0;
}

/** Reads an emirate from free text such as a CSV cell. Null when absent or ambiguous. */
export function parseEmirate(value: string): Emirate | null {
  const text = value.replace(/_/g, " ").trim().toLowerCase();
  if (text === "rak") return "ras_al_khaimah";
  if (text === "uaq") return "umm_al_quwain";
  if (text === "auh") return "abu_dhabi";
  if (text === "dxb") return "dubai";
  const found = findEmirates(text);
  return found.length === 1 ? found[0]! : null;
}
