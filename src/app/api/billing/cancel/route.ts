import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { planFor } from "@/lib/billing/entitlement";
import { getSubscription, markCancelAtPeriodEnd } from "@/lib/billing/repo";
import { billingEnabled, cancelAtPeriodEnd } from "@/lib/billing/razorpay";
import { logEvent } from "@/lib/log";
import { rateLimited } from "@/lib/rate-limit";

/** Stops renewal. The customer keeps Pro until the end of the period they have already paid for. */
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
  if (!sub || planFor(sub, true) !== "pro" || sub.cancelAtPeriodEnd) return Response.json({ error: "There is no active subscription to cancel." }, { status: 409 });
  try {
    await cancelAtPeriodEnd(sub.razorpaySubscriptionId);
    await markCancelAtPeriodEnd(db, session.workspaceId);
    await audit(session, "billing.cancel", "Cancelled the Pro subscription at the end of the period", null);
    return Response.json({ ok: true });
  } catch (e) {
    logEvent("error", "billing.cancel_failed", { message: e instanceof Error ? e.message : String(e) });
    return Response.json({ error: "We could not cancel just now. Please try again in a moment." }, { status: 502 });
  }
}
