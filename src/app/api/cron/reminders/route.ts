import { createHash, timingSafeEqual } from "node:crypto";
import { getDb } from "@/db";
import { runDueReminders } from "@/lib/email/auto-reminders";
import { runDueDigests } from "@/lib/email/owner-digest";
import { runDueSends } from "@/lib/email/scheduled-send";
import { runTrialEndingNotices } from "@/lib/email/trial-ending";
import { logEvent } from "@/lib/log";

export const maxDuration = 60;

const digest = (s: string) => createHash("sha256").update(s).digest();

/**
 * The daily reminder job (see vercel.json). Vercel calls it with `Authorization: Bearer <CRON_SECRET>`. Without the
 * secret configured, or with a wrong one, nothing runs. Responds with counts only, never with customer data.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return Response.json({ error: "Not configured" }, { status: 503 });
  const given = request.headers.get("authorization") ?? "";
  if (!timingSafeEqual(digest(given), digest(`Bearer ${secret}`))) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const summary = await runDueReminders(getDb());
  logEvent("info", "reminders.run", { ...summary });
  // Scheduled invoice sends ride on this same daily job (the plan allows only a couple of cron entries). A failure here must not hide the reminder counts.
  let scheduledSends: Awaited<ReturnType<typeof runDueSends>> | { error: true };
  try {
    scheduledSends = await runDueSends(getDb());
    logEvent("info", "scheduled_send.run", { ...scheduledSends });
  } catch (err) {
    logEvent("warn", "scheduled_send.run_failed", { message: err instanceof Error ? err.message.slice(0, 200) : "unknown" });
    scheduledSends = { error: true };
  }
  // The owner's morning summary also rides on this job. Same rule: a failure must not hide the other counts.
  let digests: Awaited<ReturnType<typeof runDueDigests>> | { error: true };
  try {
    digests = await runDueDigests(getDb());
    logEvent("info", "digest.run", { ...digests });
  } catch (err) {
    logEvent("warn", "digest.run_failed", { message: err instanceof Error ? err.message.slice(0, 200) : "unknown" });
    digests = { error: true };
  }
  // And the one-off "your free trial ends soon" notice (only does anything while billing is on).
  let trialNotices: Awaited<ReturnType<typeof runTrialEndingNotices>> | { error: true };
  try {
    trialNotices = await runTrialEndingNotices(getDb());
    logEvent("info", "trial_notice.run", { ...trialNotices });
  } catch (err) {
    logEvent("warn", "trial_notice.run_failed", { message: err instanceof Error ? err.message.slice(0, 200) : "unknown" });
    trialNotices = { error: true };
  }
  return Response.json({ ...summary, scheduledSends, digests, trialNotices }, { headers: { "Cache-Control": "no-store" } });
}
