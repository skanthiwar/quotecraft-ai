import { getDb } from "@/db";
import { clientIp } from "@/lib/audit";
import { consume } from "@/lib/rate-limit";
import { getSessionFromRequest } from "@/lib/auth/session";
import { recordView } from "@/lib/share/repo";

/**
 * Called by the shared page itself, from the visitor's browser, once the page has opened. That is what makes a
 * "viewed" count real: a link preview (WhatsApp, Slack, a mail scanner) fetches the HTML but does not run the page,
 * so it never reaches here. The owner's own visit (signed in to the same workspace) is not counted.
 */
export async function POST(request: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  // Cheap guard: a script cannot inflate the "opened" count or hammer the database. A real person opens a link a handful of times.
  const allowed = await consume(getDb(), `view-ip:${clientIp(request.headers) ?? "unknown"}`, { limit: 120, windowSec: 3600 }).then((r) => r.allowed, () => true);
  if (!allowed) return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  const session = await getSessionFromRequest(request).catch(() => null);
  await recordView(getDb(), token, session?.workspaceId ?? null).catch(() => "ignored");
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
