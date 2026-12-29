import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { denyUnless } from "@/lib/auth/permissions";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { readJson } from "@/lib/http";
import { rateLimited } from "@/lib/rate-limit";
import { respondToOffer, subscriptionBlockMessage } from "@/lib/team/ownership";

/**
 * The person the workspace was offered to accepts or declines. Who they are comes from their own session (never from the request),
 * and the offer must be addressed to them in the workspace they are working in. Any role may answer: it is their own offer.
 */
export async function POST(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "view");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;

  const body = (await readJson(request).catch(() => null)) as { decision?: unknown } | null;
  const decision = body?.decision === "accept" || body?.decision === "decline" ? body.decision : null;
  if (!decision) return Response.json({ error: "Choose accept or decline." }, { status: 422 });

  const r = await respondToOffer(getDb(), session.workspaceId, session.user.id, decision);
  if (!r.ok) {
    if (r.reason === "subscription") return Response.json({ error: subscriptionBlockMessage }, { status: 409 });
    return Response.json({ error: "This offer is no longer valid. It may have expired or been withdrawn." }, { status: 404 });
  }
  // The audit line is written by the person who answered, in this workspace. Names only.
  if (r.decision === "accept") await audit(session, "team.ownership_accept", `${r.toName} accepted ownership from ${r.fromName}`);
  else await audit(session, "team.ownership_decline", `${r.toName} declined ownership`);
  return Response.json({ ok: true, decision: r.decision });
}
