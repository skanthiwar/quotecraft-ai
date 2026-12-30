/**
 * How the "Recent activity" list is shaped for reading: which kind each row is, the filter chips, grouping by day
 * (Indian time), and folding identical neighbours into one row with a count. Pure functions, no React, so they are tested alone.
 */

export interface ActivityInput {
  id: string;
  action: string;
  summary: string;
  ip: string | null;
  /** ISO time. */
  createdAt: string;
}

export type ActivityFilter = "all" | "security" | "signins" | "work";
export const FILTERS: { id: ActivityFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "security", label: "Security" },
  { id: "signins", label: "Sign-ins" },
  { id: "work", label: "Documents and team" },
];

const SECURITY = new Set(["auth.sign_in_failed", "auth.locked", "auth.password_reset_requested", "auth.password_reset"]);

export const isSecurity = (action: string) => SECURITY.has(action);

/** The one chip a row belongs to (besides All). */
export function kindOf(action: string): Exclude<ActivityFilter, "all"> {
  if (SECURITY.has(action)) return "security";
  if (action === "auth.sign_in") return "signins";
  return "work";
}

export interface ActivityItem {
  key: string;
  action: string;
  summary: string;
  ip: string | null;
  /** ISO time of the newest row folded into this one. */
  at: string;
  count: number;
  security: boolean;
}
export interface ActivityDay {
  /** "Today, 29 Dec", "Yesterday, 28 Dec" or "Thu, 24 Dec" (with the year when it is not this year). Always the real date. */
  label: string;
  items: ActivityItem[];
}

const IST = "Asia/Kolkata";
/** en-CA gives YYYY-MM-DD, which compares and subtracts easily. */
const dayKey = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: IST, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const dayNumber = (key: string) => Date.parse(`${key}T00:00:00Z`) / 86_400_000;

export function dayLabel(at: Date, now: Date): string {
  const diff = dayNumber(dayKey(now)) - dayNumber(dayKey(at));
  const sameYear = dayKey(at).slice(0, 4) === dayKey(now).slice(0, 4);
  const date = new Intl.DateTimeFormat("en-IN", { timeZone: IST, day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) }).format(at);
  if (diff === 0) return `Today, ${date}`;
  if (diff === 1) return `Yesterday, ${date}`;
  const weekday = new Intl.DateTimeFormat("en-IN", { timeZone: IST, weekday: "short" }).format(at);
  return `${weekday}, ${date}`;
}

/** Row counts for each chip, before any folding. */
export function countsByFilter(rows: ActivityInput[]): Record<ActivityFilter, number> {
  const c: Record<ActivityFilter, number> = { all: rows.length, security: 0, signins: 0, work: 0 };
  for (const r of rows) c[kindOf(r.action)] += 1;
  return c;
}

/**
 * Newest first in, newest first out. Rows are filtered, then grouped by day; neighbours with the same words and the
 * same address on the same day become one row with a count (the "switched numbering" row three times in one minute).
 */
export function buildActivity(rows: ActivityInput[], filter: ActivityFilter, now: Date): ActivityDay[] {
  const days: ActivityDay[] = [];
  let currentKey = "";
  for (const r of rows) {
    if (filter !== "all" && kindOf(r.action) !== filter) continue;
    const at = new Date(r.createdAt);
    if (Number.isNaN(at.getTime())) continue;
    const k = dayKey(at);
    if (k !== currentKey) {
      days.push({ label: dayLabel(at, now), items: [] });
      currentKey = k;
    }
    const items = days[days.length - 1].items;
    const last = items[items.length - 1];
    if (last && last.action === r.action && last.summary === r.summary && last.ip === r.ip) {
      last.count += 1;
      continue;
    }
    items.push({ key: r.id, action: r.action, summary: r.summary, ip: r.ip, at: r.createdAt, count: 1, security: isSecurity(r.action) });
  }
  return days;
}

/** Keeps only the first `limit` items, across the day groups, dropping groups that end up empty. */
export function takeItems(days: ActivityDay[], limit: number): ActivityDay[] {
  let left = limit;
  const out: ActivityDay[] = [];
  for (const d of days) {
    if (left <= 0) break;
    const items = d.items.slice(0, left);
    left -= items.length;
    out.push({ label: d.label, items });
  }
  return out;
}

export const itemTotal = (days: ActivityDay[]) => days.reduce((n, d) => n + d.items.length, 0);
