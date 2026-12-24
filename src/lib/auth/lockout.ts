import { and, eq, gt, sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { consume } from "@/lib/rate-limit";

/**
 * Temporary sign-in lockout per EMAIL ADDRESS, on top of the per-IP limit: a guesser who rotates through
 * many IP addresses still cannot try more than a few passwords against one account.
 *
 * - 5 wrong passwords within 10 minutes pauses sign-in for that email until the 10 minutes are up.
 * - It is counted by email whether or not an account exists, so the answer never reveals who has an account.
 * - It is temporary on purpose. A permanent lock would let anyone lock out anyone else for good.
 *   The owner can still reset their password by email, which does not go through sign-in.
 */
export const LOCKOUT = { maxFailures: 5, windowSec: 600 } as const;

const key = (email: string) => `signin-fail:${email.trim().toLowerCase()}`;
const { apiRateLimits: t } = schema;

export async function lockStatus(db: AppDb, email: string): Promise<{ locked: false } | { locked: true; retryAfterSec: number }> {
  const windowSql = sql`make_interval(secs => ${LOCKOUT.windowSec}::double precision)`;
  const [row] = await db
    .select({
      count: t.count,
      left: sql<number>`extract(epoch from (${t.windowStart} + ${windowSql} - now()))`,
    })
    .from(t)
    .where(and(eq(t.key, key(email)), gt(t.windowStart, sql`now() - ${windowSql}`)))
    .limit(1);
  if (!row || row.count < LOCKOUT.maxFailures) return { locked: false };
  return { locked: true, retryAfterSec: Math.max(1, Math.ceil(Number(row.left))) };
}

/** Counts one wrong password. Returns true if this attempt just reached the limit. */
export async function recordFailure(db: AppDb, email: string): Promise<boolean> {
  // `consume` allows `limit` requests, so use the limit one lower to detect the moment we hit the cap.
  const { allowed } = await consume(db, key(email), { limit: LOCKOUT.maxFailures - 1, windowSec: LOCKOUT.windowSec });
  return !allowed;
}

/** A correct password clears the count. */
export async function clearFailures(db: AppDb, email: string): Promise<void> {
  await db.delete(t).where(eq(t.key, key(email)));
}

export const lockMessage = (retryAfterSec: number) => {
  const mins = Math.max(1, Math.ceil(retryAfterSec / 60));
  return `Too many incorrect attempts. For your security, sign-in is paused for about ${mins} minute${mins === 1 ? "" : "s"}. You can also reset your password by email.`;
};
