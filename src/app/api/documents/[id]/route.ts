import { z } from "zod";
import { getDb } from "@/db";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { prepareDocument } from "@/lib/documents/prepare";
import { getDocument, removeDocument, updateDocument } from "@/lib/documents/repo";
import { lockedMessage } from "@/lib/einvoice/record";
import { creditMessage, currencyLockedMessage, numberedDeleteMessage, seriesFullMessage } from "@/lib/documents/credit";
import { rateLimited } from "@/lib/rate-limit";
import { readJson } from "@/lib/http";
import { audit } from "@/lib/audit";

const idSchema = z.uuid();
const notFound = () => Response.json({ error: "Document not found" }, { status: 404 });

export async function PUT(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "write");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return notFound();

  let json: unknown;
  try {
    json = await readJson(request);
  } catch {
    return Response.json({ error: "We could not read that request. Please try again." }, { status: 400 });
  }
  const prepared = prepareDocument(json);
  if (!prepared.ok) return Response.json({ error: prepared.error, details: prepared.details }, { status: 422 });

  // Matches on id AND workspace AND type, so other people's documents (or the wrong kind) are simply "not found".
  const result = await updateDocument(getDb(), session.workspaceId, id.data, prepared.doc);
  if (result === "client") return Response.json({ error: "That client was not found." }, { status: 422 });
  if (result === "einvoice_locked") return Response.json({ error: lockedMessage }, { status: 409 });
  if (result === "edit_locked") return Response.json({ error: "This document can no longer be edited: it has been answered or paid. Make a new document, or use a credit note for an invoice." }, { status: 409 });
  if (result === "currency_locked") return Response.json({ error: currencyLockedMessage }, { status: 422 });
  if (result === "series_full") return Response.json({ error: seriesFullMessage }, { status: 422 });
  if (result === "credit_invoice" || result === "credit_limit") return Response.json({ error: creditMessage(result) }, { status: 422 });
  if (result !== "ok") return notFound();
  // Older quotations receive their number on first save after numbering was introduced.
  const saved = await getDocument(getDb(), session.workspaceId, id.data, prepared.doc.type);
  await audit(session, "document.update", `Edited ${prepared.doc.type} ${saved?.number ?? (prepared.doc.title || "(untitled)")}`, id.data);
  return Response.json({ ok: true, number: saved?.number ?? null });
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "delete");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return notFound();
  const deleted = await removeDocument(getDb(), session.workspaceId, id.data);
  if (deleted === "numbered") return Response.json({ error: numberedDeleteMessage }, { status: 409 });
  if (deleted !== "ok") return notFound();
  await audit(session, "document.delete", "Deleted a document", id.data);
  return Response.json({ ok: true });
}
