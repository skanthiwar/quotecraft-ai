import { oneLine } from "./document-email";
import { escapeHtml } from "./templates";

/**
 * The "your free trial ends soon" email, written for the owner. Plain and honest: when it ends, what they keep, what a
 * subscription costs, and that nothing is charged unless they choose to subscribe. No pressure wording, no invented deadlines.
 */
export interface TrialEndingData {
  daysLeft: number;
  /** Formatted end date, e.g. "31 Dec 2026". */
  endsOnLabel: string;
  priceInr: number;
  /** Where "See plans" goes: the billing page on this site. */
  url: string;
}

const C = { ink: "#0B1020", ink2: "#475069", ink3: "#7A8299", indigo: "#4F46E5", canvas: "#F7F8FC", border: "#E3E6F0" };
const FONT = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function trialEndingMessage(d: TrialEndingData): { subject: string; text: string; html: string } {
  const left = d.daysLeft === 1 ? "1 day" : `${d.daysLeft} days`;
  const subject = oneLine(`Your QuoteCraft AI free trial ends on ${d.endsOnLabel}`, 150);
  const paras = [
    `Your free trial of QuoteCraft AI has ${left} left. It ends on ${d.endsOnLabel}.`,
    "Your account and every document stay yours either way, and you can download all your data from Settings at any time.",
    `If you do not subscribe, your account moves to the Free plan: 10 new documents a month, 5 AI drafts and 1 repeating invoice. Pro is ₹${d.priceInr} a month (prices may be shown without GST): unlimited new documents, more AI drafts and up to 20 repeating invoices. You are only charged if you choose to subscribe, and you can cancel any time.`,
  ];
  const text = [...paras.flatMap((p) => [p, ""]), `See plans: ${d.url}`, "", "You get this once, because your free trial is about to end. We will not email you about it again."].join("\n");
  const url = escapeHtml(d.url);
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:${C.canvas};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.canvas}" style="background:${C.canvas};">
<tr><td align="center" style="padding:32px 16px;">
  <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;">
    <tr><td bgcolor="#FFFFFF" style="background:#FFFFFF;border:1px solid ${C.border};border-top:4px solid ${C.indigo};border-radius:14px;padding:28px 28px 24px;">
      <p style="margin:0 0 12px;font:800 18px/1.3 ${FONT};color:${C.ink};">Your free trial ends on ${escapeHtml(d.endsOnLabel)}</p>
      ${paras.map((p) => `<p style="margin:0 0 12px;font:400 14px/1.6 ${FONT};color:${C.ink2};">${escapeHtml(p)}</p>`).join("\n      ")}
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0;"><tr>
        <td bgcolor="${C.indigo}" style="border-radius:10px;background:${C.indigo};"><a href="${url}" target="_blank" style="display:inline-block;padding:13px 24px;font:600 15px/1 ${FONT};color:#FFFFFF;text-decoration:none;border-radius:10px;">See plans</a></td>
      </tr></table>
      <p style="margin:0;padding-top:14px;border-top:1px solid ${C.border};font:400 12px/1.6 ${FONT};color:${C.ink3};">You get this once, because your free trial is about to end. We will not email you about it again.</p>
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;
  return { subject, text, html };
}
