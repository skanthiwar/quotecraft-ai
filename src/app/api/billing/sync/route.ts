import { getDb } from "@/db";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { applyRazorpayState, getSubscription } from "@/lib/billing/repo";
import { billingEnabled, fetchSubscription } from "@/lib/billing/razorpay";
import { logEvent } from "@/lib/log";
import { rateLimited } from "@/lib/rate-limit";

/** Asks Razorpay for the latest state of this workspace's subscription (after paying, or if a webhook was missed). */
export async function POST(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "billing");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  if (!billingEnabled()) return Response.json({ error: "Payments are not switched on yet." }, { status: 503 });

  const db = getDb();
  const sub = await getSubscription(db, session.workspaceId);
  if (!sub) return Response.json({ ok: true, status: "none" });
  try {
    const latest = await fetchSubscription(sub.razorpaySubscriptionId);
    await applyRazorpayState(db, latest);
    return Response.json({ ok: true, status: latest.status });
  } catch (e) {
    logEvent("error", "billing.sync_failed", { message: e instanceof Error ? e.message : String(e) });
    return Response.json({ error: "We could not reach the payment service. Please try again in a moment." }, { status: 502 });
  }
}
