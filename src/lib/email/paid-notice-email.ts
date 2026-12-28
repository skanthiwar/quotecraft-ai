import { oneLine } from "./document-email";
import { escapeHtml } from "./templates";

/**
 * The note QuoteCraft sends to the OWNER when a client says they have paid. It is a claim, so the wording says so: check your
 * account before recording it. Everything the client typed is escaped and the subject can never contain a line break.
 */
export interface PaidNoticeEmailInput {
  /** What the client typed. */
  payerName: string;
  clientName: string;
  number: string | null;
  /** Already formatted amount and date, e.g. "₹23,600.00" and "28 Dec 2026". */
  amount: string;
  paidOn: string;
  reference: string;
  /** The owner's own page for this invoice. */
  url: string;
}

const C = { ink: "#0B1020", ink2: "#475069", ink3: "#7A8299", indigo: "#4F46E5", lavender: "#EEF1FF", canvas: "#F7F8FC", border: "#E3E6F0" };
const FONT = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function paidNoticeEmailMessage(i: PaidNoticeEmailInput): { subject: string; text: string; html: string } {
  const what = i.number ? `invoice ${i.number}` : "an invoice";
  const who = oneLine(i.clientName, 80) || "Your client";
  const subject = oneLine(`${who} says they paid ${what}`, 150);
  const name = oneLine(i.payerName, 120);
  const ref = oneLine(i.reference, 60);
  const line = `${name} (for ${who}) says they paid ${i.amount} on ${i.paidOn} for ${what}.`;
  const text = [line, ...(ref ? [`Their reference: ${ref}`] : []), "", `Open it: ${i.url}`, "", "This is only their word. Nothing has been marked paid. Please check your bank or UPI account, then record the payment or dismiss the notice. Reminders for this invoice are paused for a few days."].join("\n");
  const safeUrl = escapeHtml(i.url);
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:${C.canvas};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.canvas}" style="background:${C.canvas};"><tr><td align="center" style="padding:32px 16px;">
  <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;">
    <tr><td bgcolor="#FFFFFF" style="background:#FFFFFF;border:1px solid ${C.border};border-top:4px solid ${C.indigo};border-radius:14px;padding:30px;">
      <p style="margin:0 0 12px;font:700 18px/1.4 ${FONT};color:${C.ink};">${escapeHtml(who)} says they paid ${escapeHtml(what)}</p>
      <p style="margin:0 0 14px;font:400 15px/1.6 ${FONT};color:${C.ink2};">${escapeHtml(line)}</p>
      ${ref ? `<p style="margin:0 0 18px;padding:12px 14px;background:${C.lavender};border-radius:10px;font:400 15px/1.6 ${FONT};color:${C.ink};">Their reference: ${escapeHtml(ref)}</p>` : ""}
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px;"><tr><td bgcolor="${C.indigo}" style="border-radius:10px;background:${C.indigo};"><a href="${safeUrl}" target="_blank" style="display:inline-block;padding:13px 24px;font:600 15px/1 ${FONT};color:#FFFFFF;text-decoration:none;border-radius:10px;">Open the invoice</a></td></tr></table>
      <p style="margin:0;font:400 13px/1.55 ${FONT};color:${C.ink3};">This is only their word. Nothing has been marked paid. Please check your bank or UPI account, then record the payment or dismiss the notice. Reminders for this invoice are paused for a few days.</p>
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;
  return { subject, text, html };
}
