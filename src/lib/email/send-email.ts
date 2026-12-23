export interface EmailMessage {
  to: string;
  subject: string;
  /** Plain-text body; also used as the fallback when logging in development. */
  text: string;
  html: string;
}

export type EmailSender = (message: EmailMessage) => Promise<void>;

/**
 * Sends email through Resend's HTTP API (no SDK needed).
 *
 * Development without a Resend key: the message is printed to the server
 * terminal, so you can copy the verification/reset link from there.
 * Production without a key: throws, so a misconfiguration fails loudly
 * instead of silently dropping verification emails.
 */
export const sendEmail: EmailSender = async (message) => {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;

  if (!key || !from) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("Email is not configured: set RESEND_API_KEY and EMAIL_FROM.");
    }
    console.info(`\n[dev email] To: ${message.to}\n[dev email] Subject: ${message.subject}\n${message.text}\n`);
    return;
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: message.to, subject: message.subject, html: message.html, text: message.text }),
  });
  if (!res.ok) {
    throw new Error(`Resend rejected the email (HTTP ${res.status})`);
  }
};

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** One simple, consistent layout for all transactional emails. */
export function actionEmail(opts: { to: string; subject: string; intro: string; buttonLabel: string; url: string; outro: string }): EmailMessage {
  const { to, subject, intro, buttonLabel, url, outro } = opts;
  return {
    to,
    subject,
    text: `${intro}\n\n${buttonLabel}: ${url}\n\n${outro}`,
    html: `<div style="font-family:Inter,Arial,sans-serif;max-width:480px;margin:0 auto;color:#0B1020">
  <h2 style="margin:0 0 16px">QuoteCraft AI</h2>
  <p>${escapeHtml(intro)}</p>
  <p><a href="${escapeHtml(url)}" style="display:inline-block;background:#4F46E5;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">${escapeHtml(buttonLabel)}</a></p>
  <p style="color:#475069;font-size:13px">${escapeHtml(outro)}</p>
</div>`,
  };
}
