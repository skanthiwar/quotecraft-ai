import { getDb } from "@/db";
import { getUserFromRequest } from "@/lib/auth/session";
import { workspaceCookie } from "@/lib/auth/workspace-cookie";
import { readJson } from "@/lib/http";
import { listMyWorkspaces } from "@/lib/team/repo";

/** Chooses which of your workspaces you are working in. Only a workspace you really belong to is accepted. */
export async function POST(request: Request) {
  const user = await getUserFromRequest(request);
  if (!user) return Response.json({ error: "Your session has ended. Please sign in again." }, { status: 401 });
  const body = (await readJson(request).catch(() => null)) as { workspaceId?: unknown } | null;
  const id = typeof body?.workspaceId === "string" ? body.workspaceId : "";
  const mine = await listMyWorkspaces(getDb(), user.id);
  if (!mine.some((w) => w.id === id)) return Response.json({ error: "You are not in that workspace." }, { status: 403 });
  return Response.json({ ok: true }, { headers: { "Set-Cookie": workspaceCookie(id) } });
}
