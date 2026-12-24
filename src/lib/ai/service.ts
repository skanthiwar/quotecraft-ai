import type { AppDb } from "@/db";
import { logEvent } from "@/lib/log";
import { planOf } from "@/lib/billing/repo";
import { addTokens, getUsage, monthOf, refundCredit, reserveCredit } from "./limits";
import { AiError, type AiProvider } from "./provider";

export type AiOutcome<T> =
  | { ok: true; data: T; usage: { used: number; limit: number } }
  | { ok: false; reason: "unavailable" | "limit" | "failed"; message: string; status: number };

export const limitMessage = (limit: number, plan: string) =>
  `You have used all ${limit} AI drafts on the ${plan} plan this month. Your allowance renews on the 1st.${plan === "Free" ? " Upgrade to Pro for more." : ""}`;

export const MESSAGES = {
  unavailable: "AI drafting is not switched on yet.",
  failed: "The AI service could not finish that just now. This did not use one of your drafts. Please try again in a moment.",
};

/**
 * Runs one AI task with the safety rules around it, in this order:
 *   1. AI must be switched on;  2. take one credit (refused if the month's allowance is used up);
 *   3. run the task;  4. if it fails for any reason, give the credit back.
 * `today` is the India date (YYYY-MM-DD), which decides which month's allowance is used.
 */
export async function runAi<T extends { inputTokens: number; outputTokens: number }>(
  deps: { db: AppDb; provider: AiProvider | null; workspaceId: string; today: string },
  task: (provider: AiProvider) => Promise<T>,
): Promise<AiOutcome<Omit<T, "inputTokens" | "outputTokens">>> {
  const { db, provider, workspaceId, today } = deps;
  if (!provider) return { ok: false, reason: "unavailable", message: MESSAGES.unavailable, status: 503 };

  const month = monthOf(today);
  const plan = await planOf(db, workspaceId);
  const limit = plan.limits.aiDraftsPerMonth;
  if (!(await reserveCredit(db, workspaceId, month, limit))) {
    return { ok: false, reason: "limit", message: limitMessage(limit, plan.limits.name), status: 429 };
  }

  try {
    const { inputTokens, outputTokens, ...data } = await task(provider);
    await addTokens(db, workspaceId, month, inputTokens, outputTokens);
    return { ok: true, data, usage: await getUsage(db, workspaceId, month, limit) };
  } catch (e) {
    await refundCredit(db, workspaceId, month);
    const kind = e instanceof AiError ? e.kind : "failed";
    // "unavailable" means OUR key or balance is the problem: that needs the owner's attention.
    logEvent(kind === "unavailable" ? "error" : "warn", "ai.failed", { kind });
    return { ok: false, reason: "failed", message: MESSAGES.failed, status: 502 };
  }
}
