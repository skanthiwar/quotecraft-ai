import { getDb } from "@/db";
import { clientIp } from "@/lib/audit";
import { consume } from "@/lib/rate-limit";
import { getSessionFromRequest } from "@/lib/auth/session";
import { recordStatementView } from "@/lib/statements/share";

/**
 * Called by the shared statement page itself, from the visitor's browser, once the page has opened (so a link-preview
 * robot, which does not run the page, never reaches it). The owner's own signed-in visit is not counted.
 */
export async function POST(request: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  // Cheap guard: a script cannot inflate the "opened" count or hammer the database. A real person opens a link a handful of times.
  const allowed = await consume(getDb(), `sview-ip:${clientIp(request.headers) ?? "unknown"}`, { limit: 120, windowSec: 3600 }).then((r) => r.allowed, () => true);
  if (!allowed) return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  const session = await getSessionFromRequest(request).catch(() => null);
  await recordStatementView(getDb(), token, session?.workspaceId ?? null).catch(() => "ignored");
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
