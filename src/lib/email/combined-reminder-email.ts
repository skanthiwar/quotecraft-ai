import { oneLine } from "./document-email";
import { escapeHtml } from "./templates";

/**
 * ONE reminder to a client that lists ALL their unpaid invoices in one currency: each with its due date and balance and its
 * own private link, plus the total. Written from the business to the client, polite whether late or not. Same rules as the
 * single reminder: inline styles only, everything a user typed is escaped, the subject is one line, and QuoteCraft is
 * mentioned only in a small footer line. The total is added up by the server (never typed) and passed in already formatted.
 */
export interface CombinedReminderItem {
  /** "INV-2026-0002", or "Invoice" when it has no number. */
  label: string;
  /** Already formatted balance, e.g. "₹62,100.00". */
  balance: string;
  /** Due date already formatted, or null when the invoice has none. */
  dueLabel: string | null;
  /** Whole days past the due date (0 or less: not late). */
  daysOverdue: number;
  url: string;
}

export interface CombinedReminderInput {
  businessName: string;
  clientName: string;
  items: CombinedReminderItem[];
  /** Everything still owed across these invoices, already formatted. */
  total: string;
  replyTo: string;
}

const C = { ink: "#0B1020", ink2: "#475069", ink3: "#7A8299", indigo: "#4F46E5", lavender: "#EEF1FF", canvas: "#F7F8FC", border: "#E3E6F0" };
const FONT = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

const timing = (i: CombinedReminderItem) => (i.daysOverdue > 0 && i.dueLabel ? `due ${i.dueLabel} (${i.daysOverdue} day${i.daysOverdue === 1 ? "" : "s"} ago)` : i.dueLabel ? `due ${i.dueLabel}` : "still open");

export function combinedReminderSubject(i: Pick<CombinedReminderInput, "businessName" | "items">): string {
  const late = i.items.some((x) => x.daysOverdue > 0);
  return oneLine(`${late ? "Payment reminder" : "Friendly reminder"}: ${i.items.length} invoices from ${i.businessName}`, 150);
}

export function combinedReminderMessage(i: CombinedReminderInput): { subject: string; text: string; html: string } {
  const subject = combinedReminderSubject(i);
  const business = oneLine(i.businessName);
  const greeting = `Hi ${oneLine(i.clientName, 80) || "there"},`;
  const intro = `This is a friendly reminder from ${business} about ${i.items.length} invoices that are still unpaid. The total still to be paid is ${i.total}.`;
  const ignore = "If you have already paid any of these, thank you, and please ignore those lines.";
  const replyLine = `Questions? Just reply to this email and it will reach ${business} at ${i.replyTo}.`;
  const small = `Sent with QuoteCraft AI on behalf of ${business}. Anyone with a link can open that invoice, so please do not forward this email.`;

  const text = [
    greeting,
    "",
    intro,
    "",
    ...i.items.flatMap((x) => [`${oneLine(x.label, 60)}: ${x.balance}, ${timing(x)}`, `View: ${x.url}`, ""]),
    `Total still to be paid: ${i.total}`,
    "",
    ignore,
    replyLine,
    "",
    small,
  ].join("\n");

  const rows = i.items
    .map((x) => {
      const url = escapeHtml(x.url);
      return `<tr>
        <td style="padding:10px 0;border-bottom:1px solid ${C.border};font:600 14px/1.4 ${FONT};color:${C.ink};"><a href="${url}" target="_blank" style="color:${C.indigo};text-decoration:none;">${escapeHtml(oneLine(x.label, 60))}</a><br><span style="font:400 13px/1.4 ${FONT};color:${C.ink3};">${escapeHtml(timing(x))}</span></td>
        <td align="right" style="padding:10px 0 10px 12px;border-bottom:1px solid ${C.border};font:700 15px/1.4 ${FONT};color:${C.ink};white-space:nowrap;">${escapeHtml(x.balance)}</td>
      </tr>`;
    })
    .join("");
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
      <p style="margin:0 0 18px;font:400 16px/1.6 ${FONT};color:${C.ink2};">${escapeHtml(intro)}</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 8px;border-top:1px solid ${C.border};">${rows}
        <tr><td style="padding:12px 0 0;font:700 15px/1.4 ${FONT};color:${C.ink};">Total still to be paid</td><td align="right" style="padding:12px 0 0 12px;font:800 17px/1.4 ${FONT};color:${C.ink};white-space:nowrap;">${escapeHtml(i.total)}</td></tr>
      </table>
      <p style="margin:18px 0 10px;font:400 14px/1.6 ${FONT};color:${C.ink2};">Tap an invoice number above to open it and download the PDF.</p>
      <p style="margin:0 0 10px;font:400 14px/1.6 ${FONT};color:${C.ink2};">${escapeHtml(ignore)}</p>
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
