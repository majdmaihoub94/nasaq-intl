/**
 * RFC 9309. Firecrawl does the fetching, so its own agent name is honoured as
 * well as the general rules: a page is read only when both allow it.
 */
const AGENTS = ["firecrawlagent", "nasaqresearchbot"];

interface Rule { allow: boolean; path: string }
export interface Robots { allows(path: string): boolean; crawlDelayMs: number }

const MAX_LENGTH = 500 * 1024;
const MAX_DELAY_MS = 10_000;

/** Percent-encodes what differs only in spelling, so /café and /caf%C3%A9 compare equal. */
const normalise = (path: string) => {
  try {
    return encodeURI(decodeURI(path));
  } catch {
    return path;
  }
};

/** "*" matches anything and a final "$" anchors the end. Walks the pieces, so a hostile rule cannot cause backtracking. */
function matches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$");
  const pieces = (anchored ? pattern.slice(0, -1) : pattern).split("*");
  if (!path.startsWith(pieces[0]!)) return false;
  let at = pieces[0]!.length;
  if (pieces.length === 1) return !anchored || at === path.length;
  for (const piece of pieces.slice(1, -1)) {
    const found = path.indexOf(piece, at);
    if (found < 0) return false;
    at = found + piece.length;
  }
  const last = pieces.at(-1)!;
  return anchored ? path.length - last.length >= at && path.endsWith(last) : path.indexOf(last, at) >= 0;
}

const decide = (rules: Rule[], path: string): boolean => {
  let best: Rule | null = null;
  for (const rule of rules) {
    if (!matches(rule.path, path)) continue;
    // The longest rule wins. On a tie, allow does.
    if (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow)) best = rule;
  }
  return best?.allow ?? true;
};

export function parseRobots(text: string): Robots {
  const groups = new Map<string, { rules: Rule[]; delay: number }>();
  let current: { rules: Rule[]; delay: number }[] = [];
  let collecting = false;
  for (const raw of text.slice(0, MAX_LENGTH).split(/\r\n|\r|\n/)) {
    const line = raw.replace(/#.*$/, "");
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === "user-agent") {
      if (!collecting) current = [];
      collecting = true;
      const agent = value.toLowerCase().split("/")[0]!.trim();
      const group = groups.get(agent) ?? { rules: [], delay: 0 };
      groups.set(agent, group);
      current.push(group);
      continue;
    }
    collecting = false;
    if ((key === "allow" || key === "disallow") && value) for (const g of current) g.rules.push({ allow: key === "allow", path: normalise(value) });
    if (key === "crawl-delay" && Number(value) > 0) for (const g of current) g.delay = Number(value) * 1000;
  }
  const general = groups.get("*");
  const own = AGENTS.flatMap((a) => groups.get(a) ?? []);
  const applied = [...own, ...(general ? [general] : [])];
  return {
    allows: (path) => applied.every((g) => decide(g.rules, normalise(path))),
    crawlDelayMs: Math.min(MAX_DELAY_MS, Math.max(0, ...applied.map((g) => g.delay))),
  };
}
