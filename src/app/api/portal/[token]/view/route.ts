import { getDb } from "@/db";
import { clientIp } from "@/lib/audit";
import { getSessionFromRequest } from "@/lib/auth/session";
import { recordPortalView } from "@/lib/portal/repo";
import { consume } from "@/lib/rate-limit";

/** Called by the opened portal page itself, from the visitor's browser (so a link-preview robot is never counted). The owner's own visit is not counted. */
export async function POST(request: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const allowed = await consume(getDb(), `pview-ip:${clientIp(request.headers) ?? "unknown"}`, { limit: 120, windowSec: 3600 }).then((r) => r.allowed, () => true);
  if (allowed) {
    const session = await getSessionFromRequest(request).catch(() => null);
    await recordPortalView(getDb(), token, session?.workspaceId ?? null).catch(() => "ignored");
  }
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
