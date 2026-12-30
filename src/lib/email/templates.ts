/**
 * Transactional email templates (verification, password reset).
 *
 * Email clients are far more primitive than browsers: many ignore <style>
 * blocks, flexbox, web fonts and gradients. So the layout uses nested tables
 * and inline styles only, with a system-font fallback stack. This file imports only
 * the plain colour helper (itself import-free), so a preview script can run it directly.
 */
import { DEFAULT_ACCENT, accentOrDefault } from "../brand/accent";

export interface EmailMessage {
  to: string;
  subject: string;
  /** Plain-text version: used by text-only clients and for dev logging. */
  text: string;
  html: string;
}

/** Brand palette, the same tokens as the app (see globals.css). Every email uses these. */
export const C = {
  ink: "#17140F",
  ink2: "#4F4A42",
  ink3: "#6F695F",
  indigo: "#1D2124",
  indigoDeep: "#0F1113",
  violet: "#3A4046", // the lighter steel blue of the gradient
  goldLight: "#E0A77A",
  link: "#8F5129",
  lavender: "#F4F0E7",
  lavenderEdge: "#ECE6DA",
  canvas: "#F5F1EA",
  border: "#DDD6C8",
  successBg: "#DCF2E7",
  successInk: "#0B6B49",
  warningBg: "#FDEED2",
  warningInk: "#8A4B08",
  dangerInk: "#9B1C1C",
};

export const FONT = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export const escapeHtml = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/* ---------- shared building blocks: every email is made from these, so they all look like one family ---------- */
// Gradients are a bonus: every gradient sits on a solid bgcolor, so mail apps that ignore them still show the brand colour.
const GRAD = `linear-gradient(135deg,${C.indigo} 0%,${C.violet} 100%)`;
const HERO = `linear-gradient(135deg,${C.ink} 0%,#0F1113 62%,#1D2124 100%)`;

const initialOf = (name: string) => (name.match(/[\p{L}\p{N}]/u)?.[0] ?? "Q").toUpperCase();

/**
 * A business's own accent colour for the emails it sends to ITS clients. Missing or the default = exactly the QuoteCraft look
 * (charcoal with a soft gradient); a custom colour is used as a plain solid, which every mail app shows the same.
 */
const customAccent = (a?: string | null): string | null => {
  const hex = accentOrDefault(a);
  return hex === DEFAULT_ACCENT ? null : hex;
};
/** The colour for a text link in an email: the business's own accent, or the QuoteCraft copper. */
export const accentLink = (a?: string | null): string => customAccent(a) ?? C.link;
const fillFor = (a?: string | null) => {
  const c = customAccent(a);
  return c ? { bg: c, image: "none" } : { bg: C.indigo, image: GRAD };
};

export interface FrameInput {
  /** The sender's own accent colour ("#RRGGBB") for the header tile and the line under the header. Client emails only. */
  accent?: string | null;
  /** The <title>, usually the subject. */
  title: string;
  /** Grey preview text next to the subject in the inbox list. */
  preheader: string;
  /** Who the email is from, shown in the dark header: the business for client emails, "QuoteCraft" for our own. */
  brand: string;
  /** Small caps label on the right of the header, e.g. "INVOICE". Optional. */
  eyebrow?: string;
  /** The sender's logo (absolute web address of the picture), shown at the top of the white card. Client emails only; skipped when it is not a web address. */
  logoUrl?: string | null;
  /** Already-built, already-escaped HTML for the white card. */
  body: string;
  /** Plain text for the footer under the card (escaped for you). */
  footer: string;
}

/**
 * The address of a business's logo for an email, from the private share link we put in that same email
 * (".../share/<token>" becomes ".../api/share/<token>/logo"). Null when the link is not in that shape.
 */
export function shareLogoUrl(shareUrl: string): string | null {
  return /\/share\/[^/?#]+$/.test(shareUrl) ? shareUrl.replace(/\/share\/([^/?#]+)$/, "/api/share/$1/logo") : null;
}

/** The logo block at the top of the card. White background on purpose: a dark logo would vanish on the dark header. */
function logoBlock(url: string | null | undefined, name: string): string {
  if (!url || !/^https?:\/\//i.test(url)) return "";
  return `<div style="margin:0 0 22px;"><img src="${escapeHtml(url)}" alt="${escapeHtml(name)}" height="44" style="display:block;height:auto;max-height:44px;max-width:200px;border:0;outline:none;text-decoration:none;"></div>`;
}

/** The common shell: centred 600px column, dark brand header with a gradient accent line, white card, quiet footer. */
export function emailFrame(i: FrameInput): string {
  const brand = escapeHtml(i.brand);
  const fill = fillFor(i.accent);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(i.title)}</title>
<style>@media only screen and (max-width:480px){.qc-h{padding:18px 18px !important}.qc-b{padding:26px 20px 22px !important}.qc-hide{display:none !important}.qc-cta{padding:14px 18px !important}}</style>
</head>
<body style="margin:0;padding:0;background:${C.canvas};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all;">${escapeHtml(i.preheader)}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.canvas}" style="background:${C.canvas};">
<tr><td align="center" style="padding:32px 12px 40px;">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">
    <tr><td bgcolor="${C.ink}" style="background-color:${C.ink};background-image:${HERO};border-radius:16px 16px 0 0;padding:22px 28px;" class="qc-h">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
        <td width="40" height="40" align="center" valign="middle" bgcolor="${fill.bg}" style="width:40px;height:40px;border-radius:11px;background-color:${fill.bg};background-image:${fill.image};font:800 19px/40px ${FONT};color:#FFFFFF;">${escapeHtml(initialOf(i.brand))}</td>
        <td valign="middle" style="padding-left:12px;font:800 18px/1.25 ${FONT};letter-spacing:-0.01em;color:#FFFFFF;">${brand}</td>
        ${i.eyebrow ? `<td align="right" valign="middle" class="qc-hide" style="padding-left:12px;font:700 11px/1.3 ${FONT};letter-spacing:0.12em;color:${C.goldLight};">${escapeHtml(i.eyebrow)}</td>` : ""}
      </tr></table>
    </td></tr>
    <tr><td height="4" bgcolor="${fill.bg}" style="height:4px;line-height:4px;font-size:0;background-color:${fill.bg};background-image:${fill.image};">&nbsp;</td></tr>
    <tr><td bgcolor="#FFFFFF" style="background:#FFFFFF;border:1px solid ${C.border};border-top:0;border-radius:0 0 16px 16px;padding:34px 32px 28px;" class="qc-b">
${logoBlock(i.logoUrl, i.brand)}${i.body}
    </td></tr>
    <tr><td align="center" style="padding:22px 20px 0;font:400 12px/1.65 ${FONT};color:${C.ink3};">${escapeHtml(i.footer)}</td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;
}

/** A paragraph of body text. `tone` "lead" is darker and larger; "body" is the normal grey; "small" is fine print. */
export function para(text: string, tone: "lead" | "body" | "small" = "body", mb = 16): string {
  const style = tone === "lead" ? `400 16px/1.65 ${FONT};color:${C.ink}` : tone === "small" ? `400 13px/1.6 ${FONT};color:${C.ink3}` : `400 15px/1.65 ${FONT};color:${C.ink2}`;
  return `<p style="margin:0 0 ${mb}px;font:${style};">${escapeHtml(text)}</p>`;
}

/** The sender's own words, in a soft quote box. */
export function quoteBox(text: string, accent?: string | null): string {
  const edge = customAccent(accent) ?? C.indigo;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;"><tr><td bgcolor="${C.lavender}" style="background:${C.lavender};border-left:3px solid ${edge};border-radius:0 10px 10px 0;padding:13px 16px;font:400 15px/1.6 ${FONT};color:${C.ink};white-space:pre-line;">${escapeHtml(text)}</td></tr></table>`;
}

/** A hairline-separated list of label / value rows. */
export function detailRows(rows: [string, string][], opts: { bold?: boolean } = {}): string {
  if (!rows.length) return "";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows
    .map(
      ([l, v], n) =>
        `<tr><td style="padding:9px 0;${n ? `border-top:1px solid ${C.border};` : ""}font:400 14px/1.4 ${FONT};color:${C.ink3};">${escapeHtml(l)}</td><td align="right" style="padding:9px 0 9px 14px;${n ? `border-top:1px solid ${C.border};` : ""}font:${opts.bold === false ? 400 : 600} 14px/1.4 ${FONT};color:${C.ink};">${escapeHtml(v)}</td></tr>`,
    )
    .join("")}</table>`;
}

export type Tone = "neutral" | "good" | "warn" | "danger";
const TONE: Record<Tone, { bg: string; ink: string }> = {
  neutral: { bg: C.lavenderEdge, ink: C.indigoDeep },
  good: { bg: C.successBg, ink: C.successInk },
  warn: { bg: C.warningBg, ink: C.warningInk },
  danger: { bg: "#FBE4E4", ink: C.dangerInk },
};

/**
 * The "bill" block: what the document is, the one amount that matters in large type, a status pill, and the other
 * figures underneath. Amounts arrive already formatted by the server; nothing here calculates money.
 */
export function amountCard(o: { eyebrow: string; amount: string; amountLabel: string; pill?: { text: string; tone: Tone }; rows?: [string, string][] }): string {
  const pill = o.pill
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:10px;"><tr><td bgcolor="${TONE[o.pill.tone].bg}" style="background:${TONE[o.pill.tone].bg};border-radius:999px;padding:4px 12px;font:700 12px/1.3 ${FONT};color:${TONE[o.pill.tone].ink};">${escapeHtml(o.pill.text)}</td></tr></table>`
    : "";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.lavender}" style="margin:0 0 24px;background:${C.lavender};border:1px solid ${C.lavenderEdge};border-radius:14px;">
        <tr><td style="padding:20px 22px 6px;">
          <p style="margin:0 0 4px;font:700 11px/1.3 ${FONT};letter-spacing:0.12em;color:${C.ink3};">${escapeHtml(o.eyebrow.toUpperCase())}</p>
          <p style="margin:0;font:700 13px/1.4 ${FONT};color:${C.ink2};">${escapeHtml(o.amountLabel)}</p>
          <p style="margin:2px 0 0;font:800 34px/1.2 ${FONT};letter-spacing:-0.02em;color:${C.ink};">${escapeHtml(o.amount)}</p>
          ${pill}
        </td></tr>
        ${o.rows?.length ? `<tr><td style="padding:6px 22px 14px;">${detailRows(o.rows)}</td></tr>` : `<tr><td style="padding:0 0 10px;font-size:0;line-height:0;">&nbsp;</td></tr>`}
      </table>`;
}

/** The main button. Solid brand colour with a gradient on top; always a real link with the full address shown below it. */
export function ctaButton(label: string, url: string, accent?: string | null): string {
  const fill = fillFor(accent);
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;"><tr>
        <td bgcolor="${fill.bg}" style="border-radius:12px;background-color:${fill.bg};background-image:${fill.image};">
          <a href="${escapeHtml(url)}" target="_blank" class="qc-cta" style="display:inline-block;padding:15px 30px;font:700 15px/1 ${FONT};color:#FFFFFF;text-decoration:none;border-radius:12px;">${escapeHtml(label)}</a>
        </td>
      </tr></table>`;
}

/** "Button not working?" box showing the full address, so a reader can see where a link really goes. */
export function linkFallback(url: string, accent?: string | null): string {
  const u = escapeHtml(url);
  const link = customAccent(accent) ?? C.link;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.canvas}" style="background:${C.canvas};border:1px solid ${C.border};border-radius:10px;margin:0 0 22px;"><tr>
        <td style="padding:12px 14px;font:400 12px/1.6 ${FONT};color:${C.ink2};">Button not working? Copy and paste this link into your browser:<br><a href="${u}" target="_blank" style="color:${link};word-break:break-all;text-decoration:underline;">${u}</a></td>
      </tr></table>`;
}

/** The quiet lines at the bottom of the card, above a hairline. */
export function fineLines(lines: string[]): string {
  return `<div style="border-top:1px solid ${C.border};padding-top:18px;">${lines.map((l, n) => para(l, "small", n === lines.length - 1 ? 0 : 8)).join("")}</div>`;
}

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

  const html = emailFrame({
    title: subject,
    preheader,
    brand: "QuoteCraft",
    eyebrow: "SECURE ACCOUNT EMAIL",
    body: [
      `<h1 style="margin:0 0 18px;font:800 26px/1.25 ${FONT};letter-spacing:-0.02em;color:${C.ink};">${escapeHtml(heading)}</h1>`,
      ...paragraphs.map((p) => para(p)),
      `<div style="height:10px;line-height:10px;font-size:0;">&nbsp;</div>`,
      ctaButton(buttonLabel, url),
      linkFallback(url),
      fineLines(notes),
    ].join("\n      "),
    footer: "QuoteCraft AI · Proposals and quotations, made fast. You received this email because this address was used on QuoteCraft AI.",
  });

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

/** A person's or workspace's name, safe for a subject line: one line, no control characters, not endless. */
const subjectPart = (s: string, max = 60) => s.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

export function invitationEmail(opts: { to: string; workspaceName: string; inviterName: string; roleLabel: string; url: string; days: number }): EmailMessage {
  return actionEmail({
    to: opts.to,
    subject: `${subjectPart(opts.inviterName) || "Someone"} invited you to ${subjectPart(opts.workspaceName) || "a workspace"} on QuoteCraft AI`,
    preheader: `You have been invited as ${opts.roleLabel}. The link works for ${opts.days} days.`,
    heading: "You have been invited",
    paragraphs: [
      `${opts.inviterName} invited you to join ${opts.workspaceName} on QuoteCraft AI as ${opts.roleLabel}.`,
      "Open the link below, sign in or create an account with this same email address, and accept.",
    ],
    buttonLabel: "Accept the invitation",
    url: opts.url,
    notes: [
      `This link works for ${opts.days} days and can be used once.`,
      "If you were not expecting this invitation, you can ignore this email. Nothing happens unless you accept.",
    ],
  });
}

/** Tells a member that the owner has offered them the workspace. Nothing changes until they accept it in Settings. */
export function ownershipOfferEmail(opts: { to: string; workspaceName: string; fromName: string; days: number; url: string }): EmailMessage {
  return actionEmail({
    to: opts.to,
    subject: `${subjectPart(opts.fromName) || "The owner"} wants to hand ${subjectPart(opts.workspaceName) || "a workspace"} over to you`,
    preheader: `Open Settings to accept or decline. The offer is open for ${opts.days} days.`,
    heading: "You have been offered a workspace",
    paragraphs: [
      `${opts.fromName} has offered to make you the owner of ${opts.workspaceName} on QuoteCraft AI.`,
      "As owner you would manage billing and online payments, and could delete the account. Online-payment keys saved by the current owner are removed, so Pay now stays off until you connect your own.",
      "Nothing changes unless you accept. Open Settings, then Team, to read what changes and to accept or decline.",
    ],
    buttonLabel: "Open Settings",
    url: opts.url,
    notes: [`The offer is open for ${opts.days} days.`, "If you were not expecting this, decline it or ignore this email."],
  });
}
