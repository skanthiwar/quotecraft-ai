import { sql } from "drizzle-orm";
import { connection } from "next/server";
import { getDb } from "@/db";
import { logEvent } from "@/lib/log";

/**
 * For uptime monitors: GET /api/health answers 200 when the app can reach its database, 503 when it
 * cannot. It reveals nothing but "ok" or "down", so it is safe to leave public. Point an uptime service
 * at it (see docs/monitoring.md) and have that service alert you when it stops answering 200.
 */
export async function GET() {
  await connection(); // always run for real: never answer from a build-time copy
  const started = Date.now();
  try {
    await getDb().execute(sql`select 1`);
    return Response.json({ status: "ok", db: "ok", ms: Date.now() - started }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    logEvent("error", "health.db_down", { message: e instanceof Error ? e.message.slice(0, 200) : "unknown" });
    return Response.json({ status: "down", db: "down" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
