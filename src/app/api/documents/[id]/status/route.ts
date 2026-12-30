import { z } from "zod";
import { getDb } from "@/db";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { seriesFullMessage } from "@/lib/documents/credit";
import { registeredCancelFirstMessage } from "@/lib/einvoice/record";
import { changeDocumentStatus } from "@/lib/documents/repo";
import { documentStatuses } from "@/lib/documents/status";
import { statusLabels } from "@/components/ui/badge";
import { rateLimited } from "@/lib/rate-limit";
import { readJson } from "@/lib/http";
import { audit } from "@/lib/audit";

const idSchema = z.uuid();
const bodySchema = z.object({ status: z.enum(documentStatuses) });

/** Marks a document Draft, Sent, Accepted or Declined. This is the user's own record; nothing is emailed. */
export async function PUT(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "write");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return Response.json({ error: "Document not found" }, { status: 404 });
  const body = bodySchema.safeParse(await readJson(request).catch(() => null));
  if (!body.success) return Response.json({ error: "Choose a valid status." }, { status: 422 });
  const done = await changeDocumentStatus(getDb(), session.workspaceId, id.data, body.data.status);
  if (typeof done === "object") return Response.json({ error: done.incomplete }, { status: 422 });
  if (done === "series_full") return Response.json({ error: seriesFullMessage }, { status: 422 });
  if (done === "einvoice_registered") return Response.json({ error: registeredCancelFirstMessage }, { status: 409 });
  if (done !== "ok") return Response.json({ error: "Document not found" }, { status: 404 });
  await audit(session, "document.status", `Marked a document as ${statusLabels[body.data.status]}`, id.data);
  return Response.json({ ok: true, status: body.data.status });
}
