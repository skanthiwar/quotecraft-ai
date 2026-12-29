import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { Meter } from "@/components/settings/usage-meter";
import { BillingActions } from "@/components/settings/billing-actions";
import { getDb } from "@/db";
import { getUsage, monthOf } from "@/lib/ai/limits";
import { NotAllowed } from "@/components/app/not-allowed";
import { can } from "@/lib/auth/permissions";
import { requireSession } from "@/lib/auth/session";
import { documentsThisMonth, getSubscription, planOf, schedulesRunning } from "@/lib/billing/repo";
import { PRO_PRICE_INR_PER_MONTH, PLANS } from "@/lib/billing/plans";
import { billingEnabled } from "@/lib/billing/razorpay";
import { formatIsoDate, todayIst } from "@/lib/dates";
import { hasFullAccess, workspaceStartedAt, trialState } from "@/lib/billing/trial";

export const metadata = { title: "Plan & billing · QuoteCraft AI" };

export default async function Page() {
  const session = await requireSession();
  if (!can(session.role, "billing")) return <NotAllowed role={session.role} what="see plan and billing" />;
  const db = getDb();
  const today = todayIst();
  const on = billingEnabled();
  const [plan, sub, docs, ai, schedules] = await Promise.all([
    planOf(db, session.workspaceId),
    getSubscription(db, session.workspaceId),
    documentsThisMonth(db, session.workspaceId, today),
    getUsage(db, session.workspaceId, monthOf(today)),
    schedulesRunning(db, session.workspaceId),
  ]);
  const fullAccess = on && (await hasFullAccess(db, session.workspaceId));
  const at = on && !fullAccess && plan.id !== "pro" ? await workspaceStartedAt(db, session.workspaceId) : null;
  const trial = at ? trialState({ signedUpAt: at, billingOn: true, subscribed: false }) : null;
  const aiLimit = plan.limits.aiDraftsPerMonth;
  const state = !on || fullAccess ? "off" : plan.id === "pro" ? (sub?.cancelAtPeriodEnd ? "pro_cancelling" : "pro") : plan.id === "trial" ? "trial" : sub && (sub.status === "created" || sub.status === "authenticated") ? "pending" : "free";

  return (
    <>
      <PageHeader title="Plan & billing" description="What your plan includes, what you have used this month, and how to change it." />
      <section aria-label="Your plan" className="rounded-lg border border-border bg-surface p-5 shadow-sm">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="text-xl font-bold">{plan.limits.name} plan</h2>
          {state === "pro" && sub?.currentPeriodEnd && <span className="text-sm text-ink-2">renews around {formatIsoDate(todayIst(sub.currentPeriodEnd))}</span>}
          {state === "pro_cancelling" && sub?.currentPeriodEnd && <span className="text-sm text-warning-ink">ends on {formatIsoDate(todayIst(sub.currentPeriodEnd))}, then you move to Free</span>}
        </div>
        {state === "off" && (
          <p className="mt-2 text-sm text-ink-2">{fullAccess ? "This workspace has the full allowance with no trial and no expiry." : "Payments are not switched on yet, so everyone has the full beta allowance for now. You will be told before anything changes."}</p>
        )}
        {trial?.phase === "trial" && (
          <p className="mt-2 text-sm text-ink-2">Your free trial has {trial.daysLeft === 1 ? "1 day" : `${trial.daysLeft} days`} left and ends on {formatIsoDate(trial.endsOn)}. Everything is included until then. After that you keep your account and data on the Free plan unless you subscribe.</p>
        )}
        {trial?.phase === "expired" && state === "free" && (
          <p className="mt-2 text-sm text-ink-2">Your free trial ended on {formatIsoDate(trial.endedOn)}. You are on the Free plan; subscribe to Pro for unlimited documents.</p>
        )}
        {state === "pending" && (
          <p className="mt-2 text-sm text-ink-2">Your payment has not been confirmed yet. If you have just paid, press “I have paid: refresh”. It can take a minute.</p>
        )}

        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          <Meter label="New documents this month" used={docs} limit={plan.limits.documentsPerMonth} />
          <Meter label="AI drafts this month" used={ai.used} limit={aiLimit} />
          <Meter label="Repeating invoices" used={schedules} limit={plan.limits.recurringSchedules} />
        </div>

        <div className="mt-5">
          <BillingActions state={state} />
        </div>
      </section>

      <section aria-label="Plans" className="mt-6 grid gap-4 md:grid-cols-2">
        {(["free", "pro"] as const).map((id) => {
          const p = PLANS[id];
          return (
            <div key={id} className={`rounded-lg border bg-surface p-5 ${plan.id === id ? "border-indigo" : "border-border"}`}>
              <h3 className="text-lg font-bold">{p.name}</h3>
              <p className="mt-1 text-2xl font-bold">{id === "free" ? "₹0" : `₹${PRO_PRICE_INR_PER_MONTH}`}<span className="text-sm font-medium text-ink-3">{id === "free" ? "" : " / month"}</span></p>
              <ul className="mt-3 space-y-1.5 text-sm text-ink-2">
                <li>{p.documentsPerMonth === null ? "Unlimited new documents" : `${p.documentsPerMonth} new documents a month`}</li>
                <li>{p.aiDraftsPerMonth} AI drafts a month</li>
                <li>{p.recurringSchedules === 1 ? "1 repeating invoice" : `Up to ${p.recurringSchedules} repeating invoices`}</li>
                <li>Quotations, proposals, GST invoices, credit notes, PDFs</li>
              </ul>
            </div>
          );
        })}
      </section>
      <p className="mt-4 text-xs text-ink-3">
        Payments are handled by Razorpay on their own page: QuoteCraft never sees your card or bank details. Prices may be shown without GST. Questions? See <Link href="/settings" className="font-semibold text-link hover:text-link-hover hover:underline">Settings</Link>.
      </p>
    </>
  );
}
