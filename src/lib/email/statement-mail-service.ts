import { renderToBuffer } from "@react-pdf/renderer";
import { and, desc, eq } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { formatIsoDate } from "@/lib/dates";
import { logEvent } from "@/lib/log";
import { formatMoney } from "@/lib/money";
import { registerPdfFonts } from "@/lib/pdf/fonts";
import { StatementPdf } from "@/lib/pdf/statement-pdf";
import { loadPublicStatement } from "@/lib/statements/public-statement";
import { createOrRotateStatementShare, findStatementByToken, getStatementShare, type StatementPeriod } from "@/lib/statements/share";
import { documentEmailMessage } from "./document-email";
import { DAILY_EMAIL_CAP, emailsSentToday, type SentEmail } from "./document-mail-service";
import { FAILURE_MESSAGES, sendDocumentMail, type SendFailure } from "./send-document";

const { statementEmails: e, statementShares: s } = schema;

/** The latest emails for one statement link, newest first. RULE: workspace-scoped. */
export async function listStatementEmails(db: AppDb, workspaceId: string, p: StatementPeriod, limit = 5): Promise<SentEmail[]> {
  return db
    .select({ toEmail: e.toEmail, status: e.status, createdAt: e.createdAt })
    .from(e)
    .innerJoin(s, and(eq(s.id, e.shareId), eq(s.workspaceId, e.workspaceId)))
    .where(and(eq(e.workspaceId, workspaceId), eq(s.clientId, p.clientId), eq(s.currency, p.currency), eq(s.fromDate, p.from), eq(s.toDate, p.to)))
    .orderBy(desc(e.createdAt))
    .limit(limit);
}

export type StatementEmailFailure = "not_found" | "no_invoices" | "bad_period" | "limit" | "link_off" | "unavailable" | "daily_limit" | SendFailure;
export type StatementEmailResult = { ok: true } | { ok: false; reason: StatementEmailFailure; message: string };

const MESSAGES: Record<Exclude<StatementEmailFailure, SendFailure>, string> = {
  not_found: "Client not found",
  no_invoices: "This client has no invoices in that currency, so there is no statement to email.",
  bad_period: "Choose a period that starts on or before the day it ends.",
  limit: "You have reached the limit of 100 statement links.",
  link_off: "The share link for this statement is turned off. Turn it back on first: the email carries that link.",
  unavailable: "We could not prepare this statement. Please check your business name in Settings and try again.",
  daily_limit: `You have reached today's limit of ${DAILY_EMAIL_CAP} emails. Please try again tomorrow.`,
};
const fail = (reason: Exclude<StatementEmailFailure, SendFailure>) => ({ ok: false as const, reason, message: MESSAGES[reason] });

/**
 * Emails one client's statement for a fixed period: the private share link plus the PDF. The caller has already
 * proven who the user is; everything here is scoped to that workspace. The link is made if there is none for this
 * period, but never switched back on behind the owner's back if they turned it off. The figures are read from saved
 * records at the moment of sending, with the same code as the owner's own statement.
 */
export async function emailStatement(
  db: AppDb,
  workspaceId: string,
  period: StatementPeriod,
  input: { to: string; replyTo: string; message: string; /** The site address the owner is using, taken from the request, never from a setting that could be stale. */ baseUrl: string },
): Promise<StatementEmailResult> {
  let link = await getStatementShare(db, workspaceId, period);
  if (!link) {
    const made = await createOrRotateStatementShare(db, workspaceId, period);
    if (!made.ok) return fail(made.reason);
    link = made.share;
  }
  if (!link.active) return fail("link_off");
  if ((await emailsSentToday(db, workspaceId)) >= DAILY_EMAIL_CAP) return fail("daily_limit");

  const shared = await findStatementByToken(db, link.token);
  const pub = shared ? await loadPublicStatement(shared) : null;
  if (!shared || !pub) return fail("unavailable");
  const st = pub.statement;
  const url = `${input.baseUrl.replace(/\/+$/, "")}/share/statement/${link.token}`;

  registerPdfFonts();
  const pdf = await renderToBuffer(StatementPdf({ data: pub.pdf }));
  const facts = [
    { label: "Period", value: `${formatIsoDate(st.from)} to ${formatIsoDate(st.to)}` },
    { label: "Balance due", value: formatMoney(st.closing, st.currency) },
  ];
  const mail = documentEmailMessage({ businessName: pub.pdf.seller.name, accent: pub.pdf.seller.accent, docLabel: "Statement of account", number: null, clientName: pub.pdf.clientName, facts, message: input.message, url, replyTo: input.replyTo, hasPdf: true });
  const safe = pub.pdf.clientName.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "client";

  const sent = await sendDocumentMail({
    to: input.to,
    replyTo: input.replyTo,
    fromName: pub.pdf.seller.name,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    attachment: { filename: `statement-${safe}-${st.from}-to-${st.to}.pdf`, content: Buffer.from(pdf) },
  });

  const shareId = shared.linkId;
  if (sent.ok) {
    await db.insert(e).values({ workspaceId, shareId, toEmail: input.to, status: "sent" });
    return { ok: true };
  }
  // The provider's own words go to our logs, not to the screen or the database.
  logEvent("warn", "email.statement_failed", { reason: sent.reason, detail: sent.detail.slice(0, 200) });
  await db.insert(e).values({ workspaceId, shareId, toEmail: input.to, status: "failed", error: FAILURE_MESSAGES[sent.reason] });
  return { ok: false, reason: sent.reason, message: FAILURE_MESSAGES[sent.reason] };
}
