import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { clientIp } from "@/lib/audit";
import { findPortalByToken } from "@/lib/portal/repo";
import { consume } from "@/lib/rate-limit";
import { ensureShare } from "@/lib/share/repo";

const gone = () => new Response("This document is not available. Please contact the business that sent you this page.", { status: 404, headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" } });

/**
 * A row on the client portal lands here. The portal token proves which client it is; the document must belong to that client in
 * that workspace. We then send the visitor to that document's own private link (making it if it does not exist yet, never replacing
 * an existing one, and never reviving one the owner turned off), so accepting, "I have paid", Pay now and the PDF all behave exactly
 * as they do from a link sent directly. A plain link (not prefetched by the site), with a per-address limit.
 */
export async function GET(request: Request, ctx: { params: Promise<{ token: string; docId: string }> }) {
  const { token, docId } = await ctx.params;
  const db = getDb();
  const allowed = await consume(db, `portal-open-ip:${clientIp(request.headers) ?? "unknown"}`, { limit: 120, windowSec: 3600 }).then((r) => r.allowed, () => true);
  if (!allowed) return new Response("Too many requests. Please wait a while and try again.", { status: 429, headers: { "Retry-After": "600", "Cache-Control": "no-store" } });
  if (!z.uuid().safeParse(docId).success) return gone();
  const portal = await findPortalByToken(db, token);
  if (!portal) return gone();
  const d = schema.documents;
  const [doc] = await db.select({ id: d.id }).from(d).where(and(eq(d.id, docId), eq(d.workspaceId, portal.workspaceId), eq(d.clientId, portal.clientId))).limit(1);
  if (!doc) return gone();
  const docToken = await ensureShare(db, portal.workspaceId, doc.id);
  if (!docToken) return gone();
  return new Response(null, { status: 302, headers: { Location: `/share/${docToken}`, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
