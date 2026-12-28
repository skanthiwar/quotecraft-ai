import { escapeHtml } from "./templates";

/**
 * The email a business sends to ITS client with a quotation, invoice or credit note. It is written from the
 * business to the client, so it carries the business name, not QuoteCraft's: the only mention of QuoteCraft is a
 * small line at the bottom. Inline styles and tables only, like our other emails (many mail apps ignore the rest).
 * Everything that comes from a user is escaped, and the subject can never contain a line break.
 */

export interface DocumentEmailInput {
  businessName: string;
  /** "Invoice", "Tax invoice", "Quotation" or "Credit note". */
  docLabel: string;
  number: string | null;
  clientName: string;
  /** Already formatted for display, e.g. { label: "Balance due", value: "₹23,600.00" }. */
  facts: { label: string; value: string }[];
  /** The sender's own words, optional. Plain text. */
  message: string;
  /** The private share link. */
  url: string;
  /** Where replies will go, so the client knows who they are writing to. */
  replyTo: string;
  /** True when a PDF is attached. */
  hasPdf: boolean;
}

const C = { ink: "#0B1020", ink2: "#475069", ink3: "#7A8299", indigo: "#4F46E5", lavender: "#EEF1FF", canvas: "#F7F8FC", border: "#E3E6F0" };
const FONT = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/** One line, no control characters, capped: safe for a subject or a display name. */
export const oneLine = (s: string, max = 120) => s.replace(/[\u0000-\u001f\u007f<>"]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

export function documentEmailSubject(i: Pick<DocumentEmailInput, "businessName" | "docLabel" | "number">): string {
  const what = i.number ? `${i.docLabel} ${i.number}` : i.docLabel;
  return oneLine(`${what} from ${i.businessName}`, 150);
}

export function documentEmailMessage(i: DocumentEmailInput): { subject: string; text: string; html: string } {
  const subject = documentEmailSubject(i);
  const business = oneLine(i.businessName);
  const what = i.number ? `${i.docLabel} ${i.number}` : i.docLabel;
  const greeting = `Hi ${oneLine(i.clientName, 80) || "there"},`;
  const intro = `${business} has sent you ${/^[aeiou]/i.test(i.docLabel) ? "an" : "a"} ${i.docLabel.toLowerCase()}${i.number ? ` (${i.number})` : ""}.`;
  const personal = i.message.trim();
  const pdfLine = i.hasPdf ? "The PDF is attached, and you can also view it online with the button below." : "You can view it online with the button below.";
  const replyLine = `Questions? Just reply to this email and it will reach ${business} at ${i.replyTo}.`;
  const small = "Sent with QuoteCraft AI on behalf of " + business + ". Anyone with the link can open it, so please do not forward it.";

  const text = [
    greeting,
    "",
    intro,
    "",
    ...(personal ? [personal, ""] : []),
    ...i.facts.map((f) => `${f.label}: ${f.value}`),
    ...(i.facts.length ? [""] : []),
    pdfLine,
    `View ${what}: ${i.url}`,
    "",
    replyLine,
    "",
    small,
  ].join("\n");

  const factsHtml = i.facts
    .map((f) => `<tr><td style="padding:6px 0;font:400 14px/1.4 ${FONT};color:${C.ink3};">${escapeHtml(f.label)}</td><td align="right" style="padding:6px 0;font:700 15px/1.4 ${FONT};color:${C.ink};">${escapeHtml(f.value)}</td></tr>`)
    .join("");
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
      ${i.facts.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px;border-top:1px solid ${C.border};border-bottom:1px solid ${C.border};">${factsHtml}</table>` : ""}
      <p style="margin:0 0 20px;font:400 14px/1.6 ${FONT};color:${C.ink2};">${escapeHtml(pdfLine)}</p>
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px;"><tr>
        <td bgcolor="${C.indigo}" style="border-radius:10px;background:${C.indigo};">
          <a href="${safeUrl}" target="_blank" style="display:inline-block;padding:14px 26px;font:600 15px/1 ${FONT};color:#FFFFFF;text-decoration:none;border-radius:10px;">View ${escapeHtml(what)}</a>
        </td>
      </tr></table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.lavender}" style="background:${C.lavender};border-radius:10px;margin:0 0 20px;"><tr>
        <td style="padding:12px 14px;font:400 12px/1.6 ${FONT};color:${C.ink2};">Button not working? Copy and paste this link into your browser:<br><a href="${safeUrl}" target="_blank" style="color:${C.indigo};word-break:break-all;text-decoration:underline;">${safeUrl}</a></td>
      </tr></table>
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
