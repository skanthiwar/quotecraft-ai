import { getDb } from "@/db";
import { recordAudit } from "@/lib/audit";
import { getUserFromRequest } from "@/lib/auth/session";
import { workspaceCookie } from "@/lib/auth/workspace-cookie";
import { readJson } from "@/lib/http";
import { consume } from "@/lib/rate-limit";
import { acceptInvite } from "@/lib/team/repo";

/**
 * Accepts an invitation as the signed-in person. This route does NOT need a workspace (the person may not be in
 * this one yet), only a signed-in user, so it uses the user lookup rather than the workspace session.
 */
export async function POST(request: Request) {
  const user = await getUserFromRequest(request);
  if (!user) return Response.json({ error: "Please sign in first, with the email address that was invited." }, { status: 401 });
  if (!(await consume(getDb(), `join:${user.id}`, { limit: 10, windowSec: 300 })).allowed) return Response.json({ error: "Too many tries. Please wait a few minutes and try again." }, { status: 429 });

  const body = (await readJson(request).catch(() => null)) as { token?: unknown } | null;
  const token = typeof body?.token === "string" ? body.token : "";
  const r = await acceptInvite(getDb(), { id: user.id, email: user.email }, token);
  if (!r.ok) {
    const error = {
      invalid: "This invitation is not valid any more. Ask for a new one.",
      email_mismatch: "This invitation was sent to a different email address. Sign in with the invited address to accept it.",
      full: "This workspace is full, so the invitation cannot be accepted. Ask the owner to make room.",
    }[r.reason];
    return Response.json({ error }, { status: r.reason === "invalid" ? 404 : 403 });
  }
  if (!r.alreadyMember) await recordAudit(getDb(), { workspaceId: r.workspaceId, userId: user.id, action: "team.join", summary: `${user.name} joined as ${r.role}` });
  return Response.json({ ok: true }, { headers: { "Set-Cookie": workspaceCookie(r.workspaceId) } });
}
