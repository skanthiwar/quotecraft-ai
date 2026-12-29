import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { denyUnless } from "@/lib/auth/permissions";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { rateLimited } from "@/lib/rate-limit";
import { leaveWorkspace } from "@/lib/team/repo";

/** Leaves the workspace you are working in. Any role, except the owner. Your own personal workspace is not affected. */
export async function POST(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "view");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const r = await leaveWorkspace(getDb(), session.workspaceId, session.user.id);
  if (r === "owner") return Response.json({ error: "The owner cannot leave. Remove the team and keep the workspace, or delete the account." }, { status: 409 });
  if (r === "not_found") return Response.json({ error: "You are not in this workspace." }, { status: 404 });
  await audit(session, "team.leave", `${session.user.name} left the workspace`);
  return Response.json({ ok: true });
}
