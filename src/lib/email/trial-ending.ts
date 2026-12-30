import { and, asc, eq, gte, isNull, lte } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { resolveAppUrls } from "@/lib/auth/urls";
import { planFor } from "@/lib/billing/entitlement";
import { PRO_PRICE_INR_PER_MONTH } from "@/lib/billing/plans";
import { billingEnabled } from "@/lib/billing/razorpay";
import { ENDING_SOON_DAYS, fullAccessEmails, trialDays, trialLaunchDate, trialState } from "@/lib/billing/trial";
import { addDays, formatIsoDate, todayIst } from "@/lib/dates";
import { logEvent } from "@/lib/log";
import { emailConfigured, sendDocumentMail } from "./send-document";
import { trialEndingMessage } from "./trial-ending-email";

const { trialNotices: n, workspaces: w, subscriptions: s } = schema;

/** The most owners one daily run will look at / email; keeps the job well inside its time limit. */
const MAX_PER_RUN = 300;

export interface TrialEndingSummary {
  due: number;
  sent: number;
  failed: number;
  /** Billing is off or email is not set up: nothing to do. */
  skipped?: "billing_off" | "not_configured";
}

/**
 * The daily job's part: one "your trial ends soon" email per owner, in the last days of the trial, to their own verified
 * sign-in address only. Only while billing is on (the trial does not exist otherwise), and never to someone already
 * subscribed. The notice is claimed with an insert BEFORE sending (one row per workspace, ever), so overlapping runs cannot
 * send it twice; if the send fails the claim is removed so the next day retries while the trial lasts.
 * `billingOn`, `today`, `now` and the trial settings are injectable for tests.
 */
export async function runTrialEndingNotices(
  db: AppDb,
  opts: { billingOn?: boolean; today?: string; baseUrl?: string; days?: number; launchDate?: string | null; limit?: number } = {},
): Promise<TrialEndingSummary> {
  const summary: TrialEndingSummary = { due: 0, sent: 0, failed: 0 };
  const billingOn = opts.billingOn ?? billingEnabled();
  if (!billingOn) return { ...summary, skipped: "billing_off" };
  if (!emailConfigured()) return { ...summary, skipped: "not_configured" };

  const today = opts.today ?? todayIst();
  const days = opts.days ?? trialDays();
  const launchDate = opts.launchDate === undefined ? trialLaunchDate() : opts.launchDate;
  const baseUrl = (opts.baseUrl ?? resolveAppUrls(process.env).baseURL).replace(/\/+$/, "");
  // The trial cannot be near its end for anyone who signed up after this day (it starts no earlier than sign-up).
  const latestSignup = new Date(`${addDays(today, ENDING_SOON_DAYS - days)}T23:59:59+05:30`);
  // ...and the trial has not ended for anyone whose start day is earlier than this one. Without it, every finished or
  // subscribed workspace stayed a candidate forever and, past the per-run cap, could crowd out people in their last days.
  // A launch date moves the start of old accounts to the launch day, so the early cut-off only applies when it cannot matter.
  const earliestStart = addDays(today, 1 - days);
  const launchMovesStart = !!launchDate && launchDate >= earliestStart;
  const notTooOld = launchMovesStart ? undefined : gte(w.createdAt, new Date(`${earliestStart}T00:00:00+05:30`));

  const candidates = await db
    .select({ workspaceId: w.id, userId: schema.user.id, email: schema.user.email, signedUpAt: w.createdAt, status: s.status, currentPeriodEnd: s.currentPeriodEnd })
    .from(w)
    .innerJoin(schema.user, eq(schema.user.id, w.ownerUserId))
    .leftJoin(s, eq(s.workspaceId, w.id))
    .leftJoin(n, eq(n.workspaceId, w.id))
    .where(and(isNull(n.workspaceId), eq(schema.user.emailVerified, true), lte(w.createdAt, latestSignup), notTooOld))
    .orderBy(asc(w.createdAt), asc(w.id))
    .limit(opts.limit ?? MAX_PER_RUN);

  const exempt = fullAccessEmails();
  for (const c of candidates) {
    if (exempt.includes(c.email.trim().toLowerCase())) continue;
    const sub = c.status ? { status: c.status, currentPeriodEnd: c.currentPeriodEnd } : null;
    const state = trialState({ signedUpAt: c.signedUpAt, billingOn: true, subscribed: planFor(sub, true) === "pro", now: new Date(`${today}T12:00:00+05:30`), days, launchDate });
    if (state.phase !== "trial" || !state.endingSoon) continue;

    const [claimed] = await db.insert(n).values({ workspaceId: c.workspaceId, sentOn: today, trialEndsOn: state.endsOn }).onConflictDoNothing().returning({ id: n.workspaceId });
    if (!claimed) continue; // another run got there first
    summary.due++;
    try {
      const mail = trialEndingMessage({ daysLeft: state.daysLeft, endsOnLabel: formatIsoDate(state.endsOn), priceInr: PRO_PRICE_INR_PER_MONTH, url: `${baseUrl}/settings/billing` });
      const sent = await sendDocumentMail({ to: c.email, replyTo: c.email, fromName: "QuoteCraft AI", subject: mail.subject, text: mail.text, html: mail.html });
      if (sent.ok) {
        summary.sent++;
      } else {
        summary.failed++;
        await db.delete(n).where(eq(n.workspaceId, c.workspaceId)); // let tomorrow retry
        logEvent("warn", "trial_notice.send_failed", { reason: sent.reason, detail: sent.detail.slice(0, 200) });
      }
    } catch (err) {
      summary.failed++;
      await db.delete(n).where(eq(n.workspaceId, c.workspaceId)).catch(() => {});
      logEvent("warn", "trial_notice.run_failed", { message: err instanceof Error ? err.message.slice(0, 200) : "unknown" });
    }
  }
  return summary;
}
