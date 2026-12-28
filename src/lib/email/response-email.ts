import { oneLine } from "./document-email";
import { escapeHtml } from "./templates";

/**
 * The note QuoteCraft sends to the OWNER when a client accepts or declines a quotation. Plain and short. Everything the
 * client typed (their name, their note) is escaped, and the subject can never contain a line break.
 */
export interface ResponseEmailInput {
  action: "accepted" | "declined";
  /** What the client typed. */
  responderName: string;
  note: string;
  clientName: string;
  /** e.g. "QT-2026-0002" or null. */
  number: string | null;
  title: string;
  /** Already formatted, or null. */
  total: string | null;
  /** The owner's own page for this quotation. */
  url: string;
}

const C = { ink: "#0B1020", ink2: "#475069", ink3: "#7A8299", indigo: "#4F46E5", lavender: "#EEF1FF", canvas: "#F7F8FC", border: "#E3E6F0" };
const FONT = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function responseEmailMessage(i: ResponseEmailInput): { subject: string; text: string; html: string } {
  const verb = i.action === "accepted" ? "accepted" : "declined";
  const what = i.number ? `quotation ${i.number}` : "a quotation";
  const who = oneLine(i.clientName, 80) || "Your client";
  const subject = oneLine(`${who} ${verb} ${what}`, 150);
  const name = oneLine(i.responderName, 120);
  const note = i.note.trim();
  const lines = [`${name} (for ${who}) ${verb} ${what}${i.title ? `: ${oneLine(i.title, 160)}` : ""}.`, ...(i.total ? [`Total: ${i.total}`] : [])];
  const text = [...lines, ...(note ? ["", `Their note: ${note}`] : []), "", `Open it: ${i.url}`, "", "The name is what they typed on the shared page. Please confirm it with them if it matters."].join("\n");
  const safeUrl = escapeHtml(i.url);
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:${C.canvas};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.canvas}" style="background:${C.canvas};"><tr><td align="center" style="padding:32px 16px;">
  <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;">
    <tr><td bgcolor="#FFFFFF" style="background:#FFFFFF;border:1px solid ${C.border};border-top:4px solid ${C.indigo};border-radius:14px;padding:30px;">
      <p style="margin:0 0 12px;font:700 18px/1.4 ${FONT};color:${C.ink};">${escapeHtml(who)} ${verb} ${escapeHtml(what)}</p>
      <p style="margin:0 0 ${i.total ? "10" : "18"}px;font:400 15px/1.6 ${FONT};color:${C.ink2};">${escapeHtml(lines[0])}</p>
      ${i.total ? `<p style="margin:0 0 18px;font:700 16px/1.4 ${FONT};color:${C.ink};">Total: ${escapeHtml(i.total)}</p>` : ""}
      ${note ? `<p style="margin:0 0 18px;padding:12px 14px;background:${C.lavender};border-radius:10px;font:400 15px/1.6 ${FONT};color:${C.ink};white-space:pre-line;">${escapeHtml(note)}</p>` : ""}
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px;"><tr><td bgcolor="${C.indigo}" style="border-radius:10px;background:${C.indigo};"><a href="${safeUrl}" target="_blank" style="display:inline-block;padding:13px 24px;font:600 15px/1 ${FONT};color:#FFFFFF;text-decoration:none;border-radius:10px;">Open the quotation</a></td></tr></table>
      <p style="margin:0;font:400 13px/1.55 ${FONT};color:${C.ink3};">The name is what they typed on the shared page. Please confirm it with them if it matters.</p>
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;
  return { subject, text, html };
}
