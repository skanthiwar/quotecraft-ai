import { renderToBuffer } from "@react-pdf/renderer";
import { and, desc, eq } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { logEvent } from "@/lib/log";
import { formatMoney } from "@/lib/money";
import { registerPdfFonts } from "@/lib/pdf/fonts";
import { ReceiptPdf } from "@/lib/pdf/receipt-pdf";
import { loadReceiptData } from "@/lib/payments/receipt-data";
import { DAILY_EMAIL_CAP, emailsSentToday } from "./document-mail-service";
import { receiptEmailMessage } from "./receipt-email";
import { FAILURE_MESSAGES, sendDocumentMail, type SendFailure } from "./send-document";

const { documentEmails: e } = schema;

export interface SentReceipt {
  paymentId: string;
  toEmail: string;
  createdAt: Date;
}

/** The latest successfully sent receipt email for each payment of one invoice. RULE: workspace-scoped. */
export async function listSentReceipts(db: AppDb, workspaceId: string, documentId: string): Promise<Map<string, SentReceipt>> {
  const rows = await db
    .select({ paymentId: e.paymentId, toEmail: e.toEmail, createdAt: e.createdAt })
    .from(e)
    .where(and(eq(e.workspaceId, workspaceId), eq(e.documentId, documentId), eq(e.kind, "receipt"), eq(e.status, "sent")))
    .orderBy(desc(e.createdAt));
  const out = new Map<string, SentReceipt>();
  for (const r of rows) if (r.paymentId && !out.has(r.paymentId)) out.set(r.paymentId, { paymentId: r.paymentId, toEmail: r.toEmail, createdAt: r.createdAt });
  return out;
}

export type ReceiptFailure = "not_found" | "void" | "no_business" | "daily_limit" | SendFailure;
export type ReceiptResult = { ok: true } | { ok: false; reason: ReceiptFailure; message: string };

const MESSAGES: Record<Exclude<ReceiptFailure, SendFailure>, string> = {
  not_found: "Payment not found",
  void: "This invoice is cancelled, so a receipt cannot be emailed for it.",
  no_business: "Add your business name in Settings first.",
  daily_limit: `You have reached today's limit of ${DAILY_EMAIL_CAP} emails. Please try again tomorrow.`,
};
const fail = (reason: Exclude<ReceiptFailure, SendFailure>) => ({ ok: false as const, reason, message: MESSAGES[reason] });

/**
 * Emails the receipt for ONE recorded payment to the client, with the receipt PDF attached. Every figure (amount, date,
 * balance after this payment) is read from saved records by the same code as the receipt download. Nothing is sent
 * unless the owner asks, it counts toward the shared daily cap, and the owner can send it again if the client lost it.
 */
export async function emailReceipt(
  db: AppDb,
  workspaceId: string,
  invoiceId: string,
  paymentId: string,
  input: { to: string; replyTo: string; message: string },
): Promise<ReceiptResult> {
  const loaded = await loadReceiptData(db, workspaceId, invoiceId, paymentId);
  if (!loaded.ok) return fail(loaded.reason);
  if (loaded.status === "void") return fail("void");
  if ((await emailsSentToday(db, workspaceId)) >= DAILY_EMAIL_CAP) return fail("daily_limit");

  const r = loaded.data;
  const money = (v: bigint) => formatMoney(v, r.currency);
  const mail = receiptEmailMessage({
    businessName: r.seller.name,
    accent: r.seller.accent,
    clientName: r.clientName,
    receiptNumber: r.receiptNumber,
    invoiceLabel: r.invoiceNumber ? `Invoice ${r.invoiceNumber}` : "your invoice",
    amount: money(r.amount),
    paidOn: r.paidOn,
    methodLabel: r.methodLabel,
    balanceAfter: r.balanceAfter > 0n ? money(r.balanceAfter) : null,
    message: input.message,
    replyTo: input.replyTo,
  });
  registerPdfFonts();
  const pdf = await renderToBuffer(ReceiptPdf({ data: r }));
  const sent = await sendDocumentMail({
    to: input.to,
    replyTo: input.replyTo,
    fromName: r.seller.name,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    attachment: { filename: `receipt-${r.receiptNumber}.pdf`, content: Buffer.from(pdf) },
  });
  if (sent.ok) {
    await db.insert(e).values({ workspaceId, documentId: invoiceId, paymentId, kind: "receipt", toEmail: input.to, status: "sent" });
    return { ok: true };
  }
  // The provider's own words go to our logs, not to the screen or the database.
  logEvent("warn", "email.receipt_failed", { reason: sent.reason, detail: sent.detail.slice(0, 200) });
  await db.insert(e).values({ workspaceId, documentId: invoiceId, paymentId, kind: "receipt", toEmail: input.to, status: "failed", error: FAILURE_MESSAGES[sent.reason] });
  return { ok: false, reason: sent.reason, message: FAILURE_MESSAGES[sent.reason] };
}
