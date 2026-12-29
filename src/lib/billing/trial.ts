import { eq } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { addDays, todayIst } from "@/lib/dates";

/**
 * The free introductory period. Counted from the later of (a) the day the owner signed up and (b) the optional
 * TRIAL_LAUNCH_DATE, so accounts that already exist are not expired the moment you switch billing on.
 *
 * Nothing here is shown while billing is off (nobody can pay yet, so we never ask). It is also never a lock-out:
 * after the trial the account simply has the Free limits, enforced on the server, and data export stays open.
 */
export const DEFAULT_TRIAL_DAYS = 30;
const MIN_DAYS = 1;
const MAX_DAYS = 60;
/** The last days of the trial, when the banner gets more prominent. */
export const ENDING_SOON_DAYS = 3;

export function trialDays(raw: string | undefined = process.env.TRIAL_DAYS): number {
  const n = Number(raw?.trim());
  return Number.isInteger(n) && n >= MIN_DAYS && n <= MAX_DAYS ? n : DEFAULT_TRIAL_DAYS;
}

/**
 * Sign-in addresses (FULL_ACCESS_EMAILS, comma separated) whose OWN workspace never has a trial or limits: the
 * product owner's account. Compared case-blind. Empty by default, so nobody is exempt unless it is set.
 */
export function fullAccessEmails(raw: string | undefined = process.env.FULL_ACCESS_EMAILS): string[] {
  return (raw ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
}

/** True when the workspace's current owner signs in with one of the full-access addresses. */
export async function hasFullAccess(db: Pick<AppDb, "select">, workspaceId: string, raw?: string): Promise<boolean> {
  const list = fullAccessEmails(raw);
  if (list.length === 0) return false;
  const [row] = await db
    .select({ email: schema.user.email })
    .from(schema.workspaces)
    .innerJoin(schema.user, eq(schema.user.id, schema.workspaces.ownerUserId))
    .where(eq(schema.workspaces.id, workspaceId))
    .limit(1);
  return !!row && list.includes(row.email.trim().toLowerCase());
}

export function trialLaunchDate(raw: string | undefined = process.env.TRIAL_LAUNCH_DATE): string | null {
  const v = raw?.trim();
  return v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? v : null;
}

export type TrialState =
  | { phase: "off" }
  | { phase: "subscribed" }
  | { phase: "trial"; daysLeft: number; endsOn: string; endingSoon: boolean }
  | { phase: "expired"; endedOn: string };

const dayNumber = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);

/** Pure: where is this account in its trial? `subscribed` = already on Pro (see planFor). */
export function trialState(input: {
  signedUpAt: Date;
  billingOn: boolean;
  subscribed: boolean;
  now?: Date;
  days?: number;
  launchDate?: string | null;
}): TrialState {
  if (!input.billingOn) return { phase: "off" };
  if (input.subscribed) return { phase: "subscribed" };
  const today = todayIst(input.now);
  const signup = todayIst(input.signedUpAt);
  const launch = input.launchDate === undefined ? trialLaunchDate() : input.launchDate;
  const start = launch && launch > signup ? launch : signup;
  const endsOn = addDays(start, input.days ?? trialDays());
  if (today < endsOn) {
    const daysLeft = dayNumber(endsOn) - dayNumber(today);
    return { phase: "trial", daysLeft, endsOn, endingSoon: daysLeft <= ENDING_SOON_DAYS };
  }
  return { phase: "expired", endedOn: endsOn };
}

/**
 * When the trial starts counting for this workspace: when the workspace was created. For every account this is the moment of
 * sign-up (the workspace is made at sign-up), and unlike the owner's sign-up date it does not change when ownership is handed to someone else.
 */
export async function workspaceStartedAt(db: Pick<AppDb, "select">, workspaceId: string): Promise<Date | null> {
  const [row] = await db.select({ at: schema.workspaces.createdAt }).from(schema.workspaces).where(eq(schema.workspaces.id, workspaceId)).limit(1);
  return row?.at ?? null;
}
