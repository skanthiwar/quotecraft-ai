import { oneLine } from "./document-email";
import { escapeHtml } from "./templates";

/**
 * The receipt a business emails to ITS client after recording a payment. Short and warm: it confirms what was received,
 * says what is still owed (or that the invoice is paid in full), and attaches the receipt PDF. Same rules as the other
 * emails: inline styles only, everything a user typed is escaped, the subject is one line. No private link is needed.
 */
export interface ReceiptEmailInput {
  businessName: string;
  clientName: string;
  receiptNumber: string;
  /** "Invoice INV-2026-0002", or "your invoice" when it has no number. */
  invoiceLabel: string;
  /** Already formatted, e.g. "₹50,000.00". */
  amount: string;
  /** Already formatted, e.g. "28 Dec 2026". */
  paidOn: string;
  methodLabel: string;
  /** What is still owed after this payment, already formatted, or null when nothing is. */
  balanceAfter: string | null;
  /** The sender's own words, optional. */
  message: string;
  replyTo: string;
}

const C = { ink: "#0B1020", ink2: "#475069", ink3: "#7A8299", indigo: "#4F46E5", lavender: "#EEF1FF", canvas: "#F7F8FC", border: "#E3E6F0" };
const FONT = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function receiptEmailMessage(i: ReceiptEmailInput): { subject: string; text: string; html: string } {
  const business = oneLine(i.businessName);
  const subject = oneLine(`Payment received: receipt ${i.receiptNumber} from ${business}`, 150);
  const greeting = `Hi ${oneLine(i.clientName, 80) || "there"},`;
  const intro = `Thank you. ${business} has received your payment of ${i.amount} on ${i.paidOn} for ${i.invoiceLabel}. Your receipt ${i.receiptNumber} is attached.`;
  const status = i.balanceAfter ? `The amount still to be paid on this invoice is ${i.balanceAfter}.` : "This invoice is now paid in full.";
  const personal = i.message.trim();
  const replyLine = `Questions? Just reply to this email and it will reach ${business} at ${i.replyTo}.`;
  const small = `Sent with QuoteCraft AI on behalf of ${business}.`;

  const text = [greeting, "", intro, status, "", ...(personal ? [personal, ""] : []), `Amount received: ${i.amount}`, `Date: ${i.paidOn}`, `Paid by: ${i.methodLabel}`, `Receipt: ${i.receiptNumber}`, ...(i.balanceAfter ? [`Balance due: ${i.balanceAfter}`] : []), "", replyLine, "", small].join("\n");

  const row = (label: string, value: string) =>
    `<tr><td style="padding:6px 0;font:400 14px/1.4 ${FONT};color:${C.ink3};">${escapeHtml(label)}</td><td align="right" style="padding:6px 0;font:700 15px/1.4 ${FONT};color:${C.ink};">${escapeHtml(value)}</td></tr>`;
  const facts = row("Amount received", i.amount) + row("Date", i.paidOn) + row("Paid by", i.methodLabel) + row("Receipt", i.receiptNumber) + (i.balanceAfter ? row("Balance due", i.balanceAfter) : row("Status", "Paid in full"));
  const personalHtml = personal ? `<p style="margin:0 0 18px;padding:12px 14px;background:${C.lavender};border-radius:10px;font:400 15px/1.6 ${FONT};color:${C.ink};white-space:pre-line;">${escapeHtml(personal)}</p>` : "";

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:${C.canvas};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(intro)}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.canvas}" style="background:${C.canvas};">
<tr><td align="center" style="padding:32px 16px;">
  <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;">
    <tr><td style="padding:0 4px 18px;font:800 18px/1.2 ${FONT};letter-spacing:-0.01em;color:${C.ink};">${escapeHtml(business)}</td></tr>
    <tr><td bgcolor="#FFFFFF" style="background:#FFFFFF;border:1px solid ${C.border};border-top:4px solid ${C.indigo};border-radius:14px;padding:32px 30px 26px;">
      <p style="margin:0 0 14px;font:400 16px/1.6 ${FONT};color:${C.ink};">${escapeHtml(greeting)}</p>
      <p style="margin:0 0 8px;font:400 16px/1.6 ${FONT};color:${C.ink2};">${escapeHtml(intro)}</p>
      <p style="margin:0 0 18px;font:400 16px/1.6 ${FONT};color:${C.ink2};">${escapeHtml(status)}</p>
      ${personalHtml}
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px;border-top:1px solid ${C.border};border-bottom:1px solid ${C.border};">${facts}</table>
      <p style="margin:0;padding-top:16px;border-top:1px solid ${C.border};font:400 13px/1.55 ${FONT};color:${C.ink3};">${escapeHtml(replyLine)}</p>
    </td></tr>
    <tr><td align="center" style="padding:18px 16px 0;font:400 12px/1.6 ${FONT};color:${C.ink3};">${escapeHtml(small)}</td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;
  return { subject, text, html };
}
