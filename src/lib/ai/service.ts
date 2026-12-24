import type { AppDb } from "@/db";
import { logEvent } from "@/lib/log";
import { addTokens, getUsage, monthOf, refundCredit, reserveCredit, AI_MONTHLY_LIMIT } from "./limits";
import { AiError, type AiProvider } from "./provider";

export type AiOutcome<T> =
  | { ok: true; data: T; usage: { used: number; limit: number } }
  | { ok: false; reason: "unavailable" | "limit" | "failed"; message: string; status: number };

export const MESSAGES = {
  unavailable: "AI drafting is not switched on yet.",
  limit: `You have used all ${AI_MONTHLY_LIMIT} AI drafts for this month. Your allowance renews on the 1st.`,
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
  if (!(await reserveCredit(db, workspaceId, month))) {
    return { ok: false, reason: "limit", message: MESSAGES.limit, status: 429 };
  }

  try {
    const { inputTokens, outputTokens, ...data } = await task(provider);
    await addTokens(db, workspaceId, month, inputTokens, outputTokens);
    return { ok: true, data, usage: await getUsage(db, workspaceId, month) };
  } catch (e) {
    await refundCredit(db, workspaceId, month);
    const kind = e instanceof AiError ? e.kind : "failed";
    // "unavailable" means OUR key or balance is the problem: that needs the owner's attention.
    logEvent(kind === "unavailable" ? "error" : "warn", "ai.failed", { kind });
    return { ok: false, reason: "failed", message: MESSAGES.failed, status: 502 };
  }
}
