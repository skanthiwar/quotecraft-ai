import { sql } from "drizzle-orm";
import { getDb, schema, type AppDb } from "@/db";
import type { AppSession } from "@/lib/auth/session";
import { logEvent } from "@/lib/log";

const { apiRateLimits: t } = schema;

export interface Rule {
  /** Most requests allowed per window. */
  limit: number;
  windowSec: number;
}

/**
 * Per-user limits. Generous for a real person working normally, tight enough that a script
 * (or a stuck loop in the browser) cannot hammer the server or run up costs.
 */
export const RULES = {
  /** Creating a PDF is the most expensive thing we do. */
  pdf: { limit: 20, windowSec: 60 },
  /** Saving, editing, deleting documents, clients, templates and settings. */
  write: { limit: 60, windowSec: 60 },
  /** Logo uploads. */
  upload: { limit: 10, windowSec: 60 },
  /** Bill photos and PDFs attached to expenses (an hour, because someone catching up adds many at once). */
  bills: { limit: 30, windowSec: 3600 },
  /** AI drafting: each call costs real money. The monthly allowance (lib/ai/limits.ts) is the main cap. */
  ai: { limit: 10, windowSec: 60 },
  /** Downloading a full copy of your data: heavy, and needed only rarely. */
  export: { limit: 5, windowSec: 60 },
} as const satisfies Record<string, Rule>;

export type Bucket = keyof typeof RULES;

/**
 * Counts one request against `key` and says whether it is allowed. One atomic statement, so two
 * requests at the same instant cannot both slip under the limit. Blocked requests still count,
 * so hammering the endpoint does not get you extra tries.
 */
export async function consume(db: AppDb, key: string, rule: Rule): Promise<{ allowed: boolean; retryAfterSec: number }> {
  const expired = sql`${t.windowStart} <= now() - make_interval(secs => ${rule.windowSec}::double precision)`;
  const [row] = await db
    .insert(t)
    .values({ key, windowStart: sql`now()`, count: 1 })
    .onConflictDoUpdate({
      target: t.key,
      set: {
        count: sql`case when ${expired} then 1 else ${t.count} + 1 end`,
        windowStart: sql`case when ${expired} then now() else ${t.windowStart} end`,
      },
    })
    .returning({
      count: t.count,
      left: sql<number>`extract(epoch from (${t.windowStart} + make_interval(secs => ${rule.windowSec}::double precision) - now()))`,
    });
  return { allowed: row.count <= rule.limit, retryAfterSec: Math.max(1, Math.ceil(Number(row.left))) };
}

/**
 * For API routes: returns a ready-made 429 response when this user is over the limit, otherwise null.
 * If the limiter itself fails we let the request through (and log it): the route's own database work
 * would fail too if the database were really down, and we prefer not to lock everyone out over a counter.
 */
export async function rateLimited(session: AppSession, bucket: Bucket): Promise<Response | null> {
  try {
    const { allowed, retryAfterSec } = await consume(getDb(), `${bucket}:${session.user.id}`, RULES[bucket]);
    if (allowed) return null;
    logEvent("warn", "rate_limit.blocked", { bucket, retryAfterSec });
    return Response.json(
      { error: `You are going a little too fast. Please wait ${retryAfterSec} seconds and try again.` },
      { status: 429, headers: { "Retry-After": String(retryAfterSec) } },
    );
  } catch (e) {
    logEvent("error", "rate_limit.failed_open", { bucket, message: e instanceof Error ? e.message.slice(0, 200) : "unknown" });
    return null;
  }
}
