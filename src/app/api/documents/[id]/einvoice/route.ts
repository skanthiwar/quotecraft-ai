import { z } from "zod";
import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { denyUnless } from "@/lib/auth/permissions";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { einvoiceFileText } from "@/lib/einvoice/build";
import { buildForDocument, getEinvoiceEnabled, parsePasted, recordIrn } from "@/lib/einvoice/record";
import { readJson } from "@/lib/http";
import { rateLimited } from "@/lib/rate-limit";

const idSchema = z.uuid();
const notFound = () => Response.json({ error: "Document not found" }, { status: 404 });

/** Downloads the e-invoice file for one issued invoice or credit note, ready to upload on the government portal. Anyone who may view documents. */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "view");
  if (denied) return denied;
  const limited = await rateLimited(session, "pdf");
  if (limited) return limited;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return notFound();
  const db = getDb();
  if (!(await getEinvoiceEnabled(db, session.workspaceId))) return Response.json({ error: "E-invoicing is switched off. Turn it on in Settings first." }, { status: 409 });
  const built = await buildForDocument(db, session.workspaceId, id.data);
  if (!built) return notFound();
  if (built.status === "draft" || built.status === "void") return Response.json({ error: "Only an issued document (marked Sent or Paid) can be sent to the portal." }, { status: 409 });
  if (!built.payload) return Response.json({ error: "Some details are missing or not valid for the portal.", problems: built.problems }, { status: 422 });
  const safe = (built.number ?? "document").replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "document";
  return new Response(einvoiceFileText(built.payload), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="einvoice-${safe}.json"`, "Cache-Control": "no-store" },
  });
}

/** Saves what the portal returned (IRN, acknowledgement, signed QR). The IRN is checked against the document before it is kept. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "write");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return notFound();
  const json = await readJson(request).catch(() => null);
  const pasted = parsePasted(json);
  if (!pasted.ok) return Response.json({ error: pasted.error }, { status: 422 });
  const result = await recordIrn(getDb(), session.workspaceId, session.user.id, id.data, pasted.data);
  if (!result.ok) {
    const status = result.reason === "not_found" ? 404 : result.reason === "has_record" || result.reason === "used" || result.reason === "off" || result.reason === "not_issued" ? 409 : 422;
    return Response.json({ error: result.message, problems: result.problems }, { status });
  }
  await audit(session, "einvoice.record", "Recorded an IRN from the e-invoice portal", id.data);
  return Response.json({ ok: true }, { status: 201 });
}
