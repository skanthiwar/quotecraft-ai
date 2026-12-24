import { z } from "zod";
import { getDb } from "@/db";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { setDocumentStatus } from "@/lib/documents/repo";
import { documentStatuses } from "@/lib/documents/status";

const idSchema = z.uuid();
const bodySchema = z.object({ status: z.enum(documentStatuses) });

/** Marks a document Draft, Sent, Accepted or Declined. This is the user's own record; nothing is emailed. */
export async function PUT(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return Response.json({ error: "Document not found" }, { status: 404 });
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Choose a valid status." }, { status: 422 });
  const done = await setDocumentStatus(getDb(), session.workspaceId, id.data, body.data.status);
  return done ? Response.json({ ok: true, status: body.data.status }) : Response.json({ error: "Document not found" }, { status: 404 });
}
