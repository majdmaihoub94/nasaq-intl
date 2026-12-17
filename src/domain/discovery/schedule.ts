/** The UAE is UTC+4 all year, with no daylight saving. */
const UAE_OFFSET_MS = 4 * 60 * 60 * 1000;

const shifted = (date: Date) => new Date(date.getTime() + UAE_OFFSET_MS);
const fromParts = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d) - UAE_OFFSET_MS);

export function startOfUaeDay(now: Date): Date {
  const d = shifted(now);
  return fromParts(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

export function startOfUaeMonth(now: Date): Date {
  const d = shifted(now);
  return fromParts(d.getUTCFullYear(), d.getUTCMonth(), 1);
}

export type Frequency = "manual" | "daily" | "weekly" | "monthly";

/** Next run at 07:00 UAE time, always in the future. Missed runs are not replayed. */
export function nextRunAt(frequency: Frequency, from: Date): Date | null {
  if (frequency === "manual") return null;
  const d = shifted(from);
  const [y, m, day] = [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()];
  const at7 = (date: Date) => new Date(date.getTime() + 7 * 60 * 60 * 1000);
  if (frequency === "daily") return at7(fromParts(y, m, day + 1));
  if (frequency === "weekly") return at7(fromParts(y, m, day + 7));
  // The 31st becomes the last day of a shorter month.
  const lastDay = new Date(Date.UTC(y, m + 2, 0)).getUTCDate();
  return at7(fromParts(y, m + 1, Math.min(day, lastDay)));
}
