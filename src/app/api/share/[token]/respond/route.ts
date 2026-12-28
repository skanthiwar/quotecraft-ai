import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { recordAudit, clientIp } from "@/lib/audit";
import { getSessionFromRequest } from "@/lib/auth/session";
import { emailConfigured, sendDocumentMail } from "@/lib/email/send-document";
import { responseEmailMessage } from "@/lib/email/response-email";
import { readJson } from "@/lib/http";
import { logEvent } from "@/lib/log";
import { formatMoney } from "@/lib/money";
import { consume } from "@/lib/rate-limit";
import { answerQuotation, type AnswerFailure } from "@/lib/share/respond";

// Control characters (other than a newline in the note) never belong in a typed name or note.
const clean = (s: string) => s.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "").trim();

const bodySchema = z.object({
  action: z.enum(["accepted", "declined"]),
  name: z.string().transform(clean).pipe(z.string().min(2, "Please type your full name.").max(120, "That name is too long.")),
  note: z.string().max(500, "Your note is too long. Please keep it under 500 characters.").default("").transform((s) => s.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim()),
  // The client must tick the box: this is a deliberate act, never an accidental click.
  confirm: z.literal(true, { error: "Please tick the box to confirm." }),
});

const FAILURES: Record<AnswerFailure, { status: number; message: string }> = {
  not_found: { status: 404, message: "This link is no longer available." },
  not_quotation: { status: 422, message: "This document cannot be accepted online." },
  owner: { status: 403, message: "You are signed in as the owner of this quotation. Open the link in a private window to try it as a client would." },
  answered: { status: 409, message: "This quotation has already been answered. Please contact the sender if you need to change it." },
  not_open: { status: 409, message: "This quotation can no longer be answered. Please contact the sender." },
  expired: { status: 410, message: "This quotation has expired. Please contact the sender for a new one." },
};

/**
 * A client accepts or declines a quotation from its private link. No sign-in: the link is the key. Limited per link
 * and per address, requires a typed name and a ticked box, works once (only the owner can reopen it), and refuses an
 * expired quotation. The owner is told by email when it is configured. Answers with plain words only.
 */
export async function POST(request: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const db = getDb();
  const ip = clientIp(request.headers);

  // Cheap guards first. These run before any real work, so a script hammering the link costs us little.
  const perLink = await consume(db, `respond:${token.slice(0, 16)}`, { limit: 10, windowSec: 3600 });
  const perIp = await consume(db, `respond-ip:${ip ?? "unknown"}`, { limit: 30, windowSec: 3600 });
  if (!perLink.allowed || !perIp.allowed) {
    return Response.json({ error: "Too many attempts. Please wait a while and try again." }, { status: 429, headers: { "Retry-After": String(Math.max(perLink.retryAfterSec, perIp.retryAfterSec)) } });
  }

  let json: unknown;
  try {
    json = await readJson(request);
  } catch {
    return Response.json({ error: "We could not read that. Please try again." }, { status: 400 });
  }
  const body = bodySchema.safeParse(json);
  if (!body.success) return Response.json({ error: body.error.issues[0]?.message ?? "Please check what you entered." }, { status: 422 });

  const session = await getSessionFromRequest(request).catch(() => null);
  const result = await answerQuotation(db, token, { ...body.data, ip, userAgent: request.headers.get("user-agent")?.slice(0, 200) ?? null }, session?.workspaceId ?? null);
  if (!result.ok) {
    const f = FAILURES[result.reason];
    return Response.json({ error: f.message, reason: result.reason, ...(result.answered ? { answered: result.answered } : {}) }, { status: f.status });
  }

  // From here the answer is saved. Telling the owner is best effort: a failure here must never undo or hide it.
  const q = result.quote;
  try {
    await recordAudit(db, { workspaceId: q.workspaceId, userId: null, action: "quotation.client_response", targetId: q.id, summary: `A client ${result.action} ${q.number ?? "a quotation"}`, ip });
    if (emailConfigured()) {
      const [owner] = await db
        .select({ email: schema.user.email })
        .from(schema.workspaces)
        .innerJoin(schema.user, eq(schema.user.id, schema.workspaces.ownerUserId))
        .where(eq(schema.workspaces.id, q.workspaceId))
        .limit(1);
      if (owner) {
        const mail = responseEmailMessage({
          action: result.action,
          responderName: body.data.name,
          note: body.data.note,
          clientName: q.clientName,
          number: q.number,
          title: q.title,
          total: q.totalMinor !== null && q.currency ? formatMoney(q.totalMinor, q.currency) : null,
          url: `${new URL(request.url).origin}/quotations/${q.id}`,
        });
        const sent = await sendDocumentMail({ to: owner.email, replyTo: owner.email, fromName: "QuoteCraft", subject: mail.subject, text: mail.text, html: mail.html });
        if (!sent.ok) logEvent("warn", "response.notify_failed", { reason: sent.reason, detail: sent.detail.slice(0, 200) });
      }
    }
  } catch (e) {
    logEvent("warn", "response.after_save_failed", { message: e instanceof Error ? e.message.slice(0, 200) : "unknown" });
  }
  return Response.json({ ok: true, action: result.action, at: result.at.toISOString() });
}
