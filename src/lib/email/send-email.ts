import type { EmailMessage } from "./templates";

export type { EmailMessage } from "./templates";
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
    // Resend's error body describes the problem (e.g. unverified domain). It never echoes the API key.
    const detail = await res.text().catch(() => "");
    throw new Error(`Resend rejected the email (HTTP ${res.status}): ${detail.slice(0, 300)}`);
  }
};
