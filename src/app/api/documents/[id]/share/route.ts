import { z } from "zod";
import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { rateLimited } from "@/lib/rate-limit";
import { createOrRotateShare, revokeShare } from "@/lib/share/repo";

const idSchema = z.uuid();
const notFound = () => Response.json({ error: "Document not found" }, { status: 404 });
const WHY = {
  not_shareable: "A link can be made for a quotation, invoice or credit note.",
  draft: "Mark it as Sent first. A link is only for something you have issued.",
  void: "This one is cancelled, so it cannot be shared.",
} as const;

/** Makes the share link for a document, or replaces it with a new one (the old address stops working). */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "write");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return notFound();

  const r = await createOrRotateShare(getDb(), session.workspaceId, id.data);
  if (!r.ok) return r.reason === "not_found" ? notFound() : Response.json({ error: WHY[r.reason] }, { status: 422 });
  await audit(session, "share.create", "Made a share link", id.data);
  return Response.json({ ok: true, token: r.share.token, active: true, viewCount: 0, firstViewedAt: null, lastViewedAt: null });
}

/** Turns the link off. */
export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "write");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return notFound();

  if (!(await revokeShare(getDb(), session.workspaceId, id.data))) return notFound();
  await audit(session, "share.revoke", "Turned off a share link", id.data);
  return Response.json({ ok: true });
}
