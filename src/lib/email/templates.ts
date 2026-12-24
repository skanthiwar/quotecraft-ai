/**
 * Transactional email templates (verification, password reset).
 *
 * Email clients are far more primitive than browsers: many ignore <style>
 * blocks, flexbox, web fonts and gradients. So the layout uses nested tables
 * and inline styles only, with a system-font fallback stack. This file has no
 * imports on purpose, so a preview script can run it directly.
 */

export interface EmailMessage {
  to: string;
  subject: string;
  /** Plain-text version: used by text-only clients and for dev logging. */
  text: string;
  html: string;
}

const C = {
  ink: "#0B1020",
  ink2: "#475069",
  ink3: "#7A8299",
  indigo: "#4F46E5",
  lavender: "#EEF1FF",
  canvas: "#F7F8FC",
  border: "#E3E6F0",
};

const FONT = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export const escapeHtml = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

export interface ActionEmailInput {
  to: string;
  subject: string;
  /** Short grey text shown next to the subject in the inbox list. */
  preheader: string;
  heading: string;
  /** Plain sentences. Escaped for you; do not pass HTML. */
  paragraphs: string[];
  buttonLabel: string;
  url: string;
  /** Small print under the button (expiry, "ignore if this wasn't you"...). */
  notes: string[];
}

export function actionEmail(input: ActionEmailInput): EmailMessage {
  const { to, subject, preheader, heading, paragraphs, buttonLabel, url, notes } = input;

  const text = [
    heading,
    "",
    ...paragraphs.flatMap((p) => [p, ""]),
    `${buttonLabel}:`,
    url,
    "",
    ...notes,
    "",
    "QuoteCraft AI",
  ].join("\n");

  const paragraphsHtml = paragraphs
    .map(
      (p) =>
        `<p style="margin:0 0 16px;font:400 16px/1.6 ${FONT};color:${C.ink2};">${escapeHtml(p)}</p>`,
    )
    .join("");

  const notesHtml = notes
    .map(
      (n) =>
        `<p style="margin:0 0 8px;font:400 13px/1.55 ${FONT};color:${C.ink3};">${escapeHtml(n)}</p>`,
    )
    .join("");

  const safeUrl = escapeHtml(url);

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:${C.canvas};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all;">${escapeHtml(preheader)}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.canvas}" style="background:${C.canvas};">
<tr><td align="center" style="padding:40px 16px;">
  <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;">

    <tr><td style="padding:0 4px 24px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
        <td width="32" height="32" align="center" valign="middle" bgcolor="${C.indigo}" style="width:32px;height:32px;border-radius:9px;background:${C.indigo};font:800 17px/32px ${FONT};color:#FFFFFF;">Q</td>
        <td style="padding-left:10px;font:800 19px/1 ${FONT};letter-spacing:-0.02em;color:${C.ink};">QuoteCraft</td>
      </tr></table>
    </td></tr>

    <tr><td bgcolor="#FFFFFF" style="background:#FFFFFF;border:1px solid ${C.border};border-top:4px solid ${C.indigo};border-radius:16px;padding:40px 36px 32px;">
      <h1 style="margin:0 0 16px;font:800 26px/1.25 ${FONT};letter-spacing:-0.02em;color:${C.ink};">${escapeHtml(heading)}</h1>
      ${paragraphsHtml}

      <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 24px;"><tr>
        <td bgcolor="${C.indigo}" style="border-radius:10px;background:${C.indigo};">
          <a href="${safeUrl}" target="_blank" style="display:inline-block;padding:15px 30px;font:600 15px/1 ${FONT};color:#FFFFFF;text-decoration:none;border-radius:10px;">${escapeHtml(buttonLabel)}</a>
        </td>
      </tr></table>

      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.lavender}" style="background:${C.lavender};border-radius:10px;margin:0 0 24px;"><tr>
        <td style="padding:14px 16px;font:400 12px/1.6 ${FONT};color:${C.ink2};">
          Button not working? Copy and paste this link into your browser:<br>
          <a href="${safeUrl}" target="_blank" style="color:${C.indigo};word-break:break-all;text-decoration:underline;">${safeUrl}</a>
        </td>
      </tr></table>

      <div style="border-top:1px solid ${C.border};padding-top:20px;">${notesHtml}</div>
    </td></tr>

    <tr><td align="center" style="padding:24px 16px 0;font:400 12px/1.6 ${FONT};color:${C.ink3};">
      <strong style="color:${C.ink2};">QuoteCraft AI</strong> &middot; Proposals and quotations, made fast.<br>
      You received this email because this address was used on QuoteCraft AI.
    </td></tr>

  </table>
</td></tr>
</table>
</body>
</html>`;

  return { to, subject, text, html };
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] || "there";

export function verificationEmail(opts: { to: string; name: string; url: string }): EmailMessage {
  return actionEmail({
    to: opts.to,
    subject: "Confirm your email to get started with QuoteCraft AI",
    preheader: "One quick step: confirm your email address to activate your account.",
    heading: "Confirm your email address",
    paragraphs: [
      `Hi ${firstName(opts.name)}, welcome to QuoteCraft AI.`,
      "Confirm your email address to activate your account. Then you can create professional proposals and GST-ready quotations in minutes.",
    ],
    buttonLabel: "Confirm email address",
    url: opts.url,
    notes: [
      "This link expires in 1 hour for your security.",
      "If you didn't create a QuoteCraft AI account, you can safely ignore this email. No account will be activated.",
    ],
  });
}

export function resetPasswordEmail(opts: { to: string; name: string; url: string }): EmailMessage {
  return actionEmail({
    to: opts.to,
    subject: "Reset your QuoteCraft AI password",
    preheader: "Use this link to choose a new password. It expires in 1 hour.",
    heading: "Reset your password",
    paragraphs: [
      `Hi ${firstName(opts.name)}, we received a request to reset the password for your QuoteCraft AI account.`,
      "Use the button below to choose a new password.",
    ],
    buttonLabel: "Choose a new password",
    url: opts.url,
    notes: [
      "This link expires in 1 hour and can be used only once.",
      "If you didn't ask for this, you can ignore this email. Your password will not change.",
      "For your security, never forward this email or share this link with anyone.",
    ],
  });
}
