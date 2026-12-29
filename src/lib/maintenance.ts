import { lt, sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";

const { apiRateLimits, rateLimit, session, verification } = schema;

/** Our longest rate-limit window is one hour; a day of margin means nothing live is ever removed. */
const KEEP_RATE_ROWS_SEC = 24 * 3600;

export interface MaintenanceResult {
  rateLimits: number;
  sessions: number;
  verifications: number;
}

/**
 * Daily housekeeping: removes rows that can no longer matter, so tables that only ever grow (one row per
 * visitor address, per expired sign-in, per used reset link) stay small and fast.
 * - request counters whose window ended more than a day ago (ours and Better Auth's),
 * - sign-in sessions that expired more than a day ago,
 * - password-reset and verification links that expired more than a day ago.
 * Nothing here touches documents, payments, clients or the audit trail.
 */
export async function runMaintenance(db: AppDb): Promise<MaintenanceResult> {
  const day = sql`now() - interval '1 day'`;
  const a = await db.delete(apiRateLimits).where(lt(apiRateLimits.windowStart, sql`now() - make_interval(secs => ${KEEP_RATE_ROWS_SEC}::double precision)`)).returning({ k: apiRateLimits.key });
  const cutoffMs = Date.now() - KEEP_RATE_ROWS_SEC * 1000;
  const b = await db.delete(rateLimit).where(lt(rateLimit.lastRequest, cutoffMs)).returning({ k: rateLimit.id });
  const s = await db.delete(session).where(lt(session.expiresAt, day)).returning({ k: session.id });
  const v = await db.delete(verification).where(lt(verification.expiresAt, day)).returning({ k: verification.id });
  return { rateLimits: a.length + b.length, sessions: s.length, verifications: v.length };
}
