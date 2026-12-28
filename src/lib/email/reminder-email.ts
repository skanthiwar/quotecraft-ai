import { oneLine } from "./document-email";
import { escapeHtml } from "./templates";

/**
 * The payment reminder a business sends to ITS client about an unpaid invoice. Written from the business to the
 * client, in a polite tone whether the invoice is late or not yet due. Same rules as the document email: inline
 * styles only, everything a user typed is escaped, the subject is one line, and the only QuoteCraft mention is a
 * small footer line. No PDF is attached: the private link opens the invoice, where the client can download it.
 */

export interface ReminderEmailInput {
  businessName: string;
  /** "Invoice" or "Tax invoice". */
  docLabel: string;
  number: string | null;
  clientName: string;
  /** What is still owed, already formatted, e.g. "₹62,100.00". */
  balance: string;
  /** Due date already formatted, or null when the invoice has none. */
  dueLabel: string | null;
  /** Whole days past the due date (0 or less: not late). */
  daysOverdue: number;
  /** The sender's own words, optional. Plain text. */
  message: string;
  url: string;
  replyTo: string;
  /**
   * Which automatic reminder this is (1, 2 or 3). Only the automatic schedule sets it: 1 is the friendly first
   * reminder, 2 is firmer, 3 is the last one. Manual and batch reminders leave it out and keep the usual wording.
   */
  stage?: 1 | 2 | 3;
}

const C = { ink: "#0B1020", ink2: "#475069", ink3: "#7A8299", indigo: "#4F46E5", lavender: "#EEF1FF", canvas: "#F7F8FC", border: "#E3E6F0" };
const FONT = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function reminderSubject(i: Pick<ReminderEmailInput, "businessName" | "docLabel" | "number" | "daysOverdue" | "stage">): string {
  const what = i.number ? `${i.docLabel} ${i.number}` : i.docLabel;
  const late = i.daysOverdue > 0;
  const lead = late && i.stage === 2 ? "Second reminder" : late && i.stage === 3 ? "Final reminder" : late ? "Payment reminder" : "Friendly reminder";
  return oneLine(`${lead}: ${what} from ${i.businessName}`, 150);
}

export function reminderEmailMessage(i: ReminderEmailInput): { subject: string; text: string; html: string } {
  const subject = reminderSubject(i);
  const business = oneLine(i.businessName);
  const what = i.number ? `${i.docLabel} ${i.number}` : i.docLabel;
  const greeting = `Hi ${oneLine(i.clientName, 80) || "there"},`;
  const timing =
    i.daysOverdue > 0 && i.dueLabel
      ? `was due on ${i.dueLabel} (${i.daysOverdue} day${i.daysOverdue === 1 ? "" : "s"} ago)`
      : i.dueLabel
        ? `is due on ${i.dueLabel}`
        : "is still open";
  // Tone by stage. Fixed wording written here, never generated, and never a threat: no fees, no legal claims.
  const late = i.daysOverdue > 0 && !!i.dueLabel;
  const intro =
    late && i.stage === 2
      ? `We have not yet received payment for ${what} from ${business}. It ${timing}, and ${i.balance} is still unpaid. Could you please arrange payment at your earliest convenience, or reply to let us know if something is holding it up?`
      : late && i.stage === 3
        ? `This is the final reminder from ${business} about ${what}, which ${timing}. ${i.balance} is still outstanding. Please arrange payment now, or reply to this email today so we can agree a date together.`
        : `This is a friendly reminder from ${business} that ${what} ${timing}. The amount still to be paid is ${i.balance}.`;
  const ignore = "If you have already paid, thank you, and please ignore this message.";
  const personal = i.message.trim();
  const replyLine = `Questions? Just reply to this email and it will reach ${business} at ${i.replyTo}.`;
  const small = "Sent with QuoteCraft AI on behalf of " + business + ". Anyone with the link can open it, so please do not forward it.";

  const text = [greeting, "", intro, "", ...(personal ? [personal, ""] : []), `Balance due: ${i.balance}`, ...(i.dueLabel ? [`Due date: ${i.dueLabel}`] : []), "", `View ${what}: ${i.url}`, "", ignore, replyLine, "", small].join("\n");

  const row = (label: string, value: string) =>
    `<tr><td style="padding:6px 0;font:400 14px/1.4 ${FONT};color:${C.ink3};">${escapeHtml(label)}</td><td align="right" style="padding:6px 0;font:700 15px/1.4 ${FONT};color:${C.ink};">${escapeHtml(value)}</td></tr>`;
  const facts = row("Balance due", i.balance) + (i.dueLabel ? row("Due date", i.dueLabel) : "");
  const safeUrl = escapeHtml(i.url);
  const personalHtml = personal
    ? `<p style="margin:0 0 18px;padding:12px 14px;background:${C.lavender};border-radius:10px;font:400 15px/1.6 ${FONT};color:${C.ink};white-space:pre-line;">${escapeHtml(personal)}</p>`
    : "";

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
      ${personalHtml}
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px;border-top:1px solid ${C.border};border-bottom:1px solid ${C.border};">${facts}</table>
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px;"><tr>
        <td bgcolor="${C.indigo}" style="border-radius:10px;background:${C.indigo};">
          <a href="${safeUrl}" target="_blank" style="display:inline-block;padding:14px 26px;font:600 15px/1 ${FONT};color:#FFFFFF;text-decoration:none;border-radius:10px;">View ${escapeHtml(what)}</a>
        </td>
      </tr></table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.lavender}" style="background:${C.lavender};border-radius:10px;margin:0 0 20px;"><tr>
        <td style="padding:12px 14px;font:400 12px/1.6 ${FONT};color:${C.ink2};">Button not working? Copy and paste this link into your browser:<br><a href="${safeUrl}" target="_blank" style="color:${C.indigo};word-break:break-all;text-decoration:underline;">${safeUrl}</a></td>
      </tr></table>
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
