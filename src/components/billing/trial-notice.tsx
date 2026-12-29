import { getDb } from "@/db";
import { can } from "@/lib/auth/permissions";
import { requireSession } from "@/lib/auth/session";
import { getSubscription } from "@/lib/billing/repo";
import { planFor } from "@/lib/billing/entitlement";
import { PRO_PRICE_INR_PER_MONTH } from "@/lib/billing/plans";
import { billingEnabled } from "@/lib/billing/razorpay";
import { hasFullAccess, workspaceStartedAt, trialState } from "@/lib/billing/trial";
import { todayIst } from "@/lib/dates";
import { TrialBanner } from "./trial-banner";
import { TrialEndedPopup } from "./trial-ended-popup";

/** Server part: works out the trial state and shows the banner or the post-trial popup. Renders nothing while billing is off. */
export async function TrialNotice() {
  if (!billingEnabled()) return null;
  const session = await requireSession();
  // The trial and the plan are the owner's business: teammates are not shown (or asked to pay for) them.
  if (!can(session.role, "billing")) return null;
  const db = getDb();
  const [sub, at] = await Promise.all([getSubscription(db, session.workspaceId), workspaceStartedAt(db, session.workspaceId)]);
  if (!at || (await hasFullAccess(db, session.workspaceId))) return null;
  const state = trialState({ signedUpAt: at, billingOn: true, subscribed: planFor(sub, true) === "pro" });
  if (state.phase === "trial") return <TrialBanner state={state} />;
  if (state.phase === "expired") return <TrialEndedPopup today={todayIst()} priceInr={PRO_PRICE_INR_PER_MONTH} />;
  return null;
}
