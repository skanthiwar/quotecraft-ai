import { createHash, timingSafeEqual } from "node:crypto";
import { getDb } from "@/db";
import { runDueReminders } from "@/lib/email/auto-reminders";
import { logEvent } from "@/lib/log";

export const maxDuration = 60;

const digest = (s: string) => createHash("sha256").update(s).digest();

/**
 * The daily reminder job (see vercel.json). Vercel calls it with `Authorization: Bearer <CRON_SECRET>`. Without the
 * secret configured, or with a wrong one, nothing runs. Responds with counts only, never with customer data.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return Response.json({ error: "Not configured" }, { status: 503 });
  const given = request.headers.get("authorization") ?? "";
  if (!timingSafeEqual(digest(given), digest(`Bearer ${secret}`))) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const summary = await runDueReminders(getDb());
  logEvent("info", "reminders.run", { ...summary });
  return Response.json(summary, { headers: { "Cache-Control": "no-store" } });
}
