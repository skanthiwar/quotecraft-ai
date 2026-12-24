import { and, eq, sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";

const { aiUsage: t } = schema;

/** Default allowance (the beta plan). Paid and free plans set their own in lib/billing/plans.ts. Enforced on the server, never in the browser. */
export const AI_MONTHLY_LIMIT = 20;

/** "2026-03-14" -> "2026-03". */
export const monthOf = (isoDate: string) => isoDate.slice(0, 7);

/**
 * Takes one credit if any are left. One atomic statement, so ten simultaneous requests cannot take more
 * than the limit between them. Returns false when the month's allowance is used up.
 */
export async function reserveCredit(db: AppDb, workspaceId: string, month: string, limit = AI_MONTHLY_LIMIT): Promise<boolean> {
  const rows = await db
    .insert(t)
    .values({ workspaceId, month, requests: 1 })
    .onConflictDoUpdate({
      target: [t.workspaceId, t.month],
      set: { requests: sql`${t.requests} + 1` },
      setWhere: sql`${t.requests} < ${limit}`,
    })
    .returning({ requests: t.requests });
  return rows.length > 0;
}

/** Gives a credit back (the AI call failed, so it should not cost the user one). */
export async function refundCredit(db: AppDb, workspaceId: string, month: string): Promise<void> {
  await db
    .update(t)
    .set({ requests: sql`greatest(${t.requests} - 1, 0)` })
    .where(and(eq(t.workspaceId, workspaceId), eq(t.month, month)));
}

export async function addTokens(db: AppDb, workspaceId: string, month: string, input: number, output: number): Promise<void> {
  await db
    .update(t)
    .set({ inputTokens: sql`${t.inputTokens} + ${Math.max(0, Math.floor(input))}`, outputTokens: sql`${t.outputTokens} + ${Math.max(0, Math.floor(output))}` })
    .where(and(eq(t.workspaceId, workspaceId), eq(t.month, month)));
}

export async function getUsage(db: AppDb, workspaceId: string, month: string, limit = AI_MONTHLY_LIMIT): Promise<{ used: number; limit: number }> {
  const [row] = await db
    .select({ requests: t.requests })
    .from(t)
    .where(and(eq(t.workspaceId, workspaceId), eq(t.month, month)))
    .limit(1);
  return { used: row?.requests ?? 0, limit };
}
