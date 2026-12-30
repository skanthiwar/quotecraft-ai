import Link from "next/link";
import { getDb } from "@/db";
import { getUsage, monthOf } from "@/lib/ai/limits";
import { can } from "@/lib/auth/permissions";
import { requireSession } from "@/lib/auth/session";
import { freeUsageSummary, type FreeUsage, type UsageLevel } from "@/lib/billing/free-plan-text";
import { documentsThisMonth, planOf } from "@/lib/billing/repo";
import { billingEnabled } from "@/lib/billing/razorpay";
import { todayIst } from "@/lib/dates";

const TONE: Record<UsageLevel, string> = {
  ok: "border-border bg-lavender-soft text-ink-2",
  near: "border-warning-ink/30 bg-warning-bg text-warning-ink",
  reached: "border-danger/30 bg-danger-bg text-danger-ink",
};

/** The look of the line, from numbers only (so it can be checked without a database). */
export function FreePlanUsageStrip({ usage, canUpgrade }: { usage: FreeUsage; canUpgrade: boolean }) {
  const s = freeUsageSummary(usage);
  return (
    <div role="status" className={`mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border px-4 py-3 text-sm ${TONE[s.level]}`}>
      <p className="min-w-0">
        <strong className="font-semibold">Free plan this month:</strong> {s.docs} · {s.ai}.
        {s.message && <> {s.message}</>}
      </p>
      {canUpgrade ? (
        <Link href="/settings/billing" className="flex-none font-semibold text-link hover:text-link-hover hover:underline">Upgrade to Pro</Link>
      ) : (
        <span className="flex-none text-xs">Ask the account owner to upgrade.</span>
      )}
    </div>
  );
}

/** Server part: shows the monthly usage only to a workspace that is on the Free plan (after its trial, no subscription). Nothing while billing is off, on the trial or on Pro. */
export async function FreePlanUsage() {
  if (!billingEnabled()) return null;
  const session = await requireSession();
  const db = getDb();
  const plan = await planOf(db, session.workspaceId);
  if (plan.id !== "free") return null;
  const today = todayIst();
  const docsLimit = plan.limits.documentsPerMonth;
  if (docsLimit === null) return null;
  const [docsUsed, ai] = await Promise.all([documentsThisMonth(db, session.workspaceId, today), getUsage(db, session.workspaceId, monthOf(today), plan.limits.aiDraftsPerMonth)]);
  return (
    <FreePlanUsageStrip
      usage={{ docsUsed, docsLimit, aiUsed: ai.used, aiLimit: plan.limits.aiDraftsPerMonth }}
      canUpgrade={can(session.role, "billing")}
    />
  );
}
