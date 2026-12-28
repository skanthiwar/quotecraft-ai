import { oneLine } from "./document-email";

export type SendFailure = "not_configured" | "domain_unverified" | "sandbox_recipient" | "rate_limited" | "rejected";

export interface DocumentMail {
  to: string;
  replyTo: string;
  /** The business name, shown as the sender's name. */
  fromName: string;
  subject: string;
  text: string;
  html: string;
  attachment?: { filename: string; content: Buffer };
}

/** The bare address out of "Name <a@b.com>" or "a@b.com". */
export const addressOf = (from: string): string => {
  const m = /<([^<>\s]+)>/.exec(from);
  return (m ? m[1] : from).trim();
};

/** True when the configured sender is Resend's shared test address: it can only deliver to the account owner. */
export const isSandboxSender = (from: string | undefined) => !!from && /@resend\.dev$/i.test(addressOf(from));

export const emailConfigured = () => !!process.env.RESEND_API_KEY && !!process.env.EMAIL_FROM;

/** Plain words for the owner. The raw provider text is logged by the caller, never shown or stored. */
export const FAILURE_MESSAGES: Record<SendFailure, string> = {
  not_configured: "Email sending is not switched on for this site yet.",
  domain_unverified: "The email service does not accept this sender yet: the sending domain has to be verified first.",
  sandbox_recipient: "The sender is still Resend's test address, which can only email your own address. Verify your own domain to email clients.",
  rate_limited: "The email service is busy. Please try again in a minute.",
  rejected: "The email service did not accept this message. Please check the address and try again.",
};

/**
 * Sends one email through Resend's HTTP API with a reply-to and an optional PDF attachment.
 * Success means Resend ACCEPTED it, not that it was delivered or read.
 */
export async function sendDocumentMail(m: DocumentMail): Promise<{ ok: true } | { ok: false; reason: SendFailure; detail: string }> {
  const key = process.env.RESEND_API_KEY;
  const configured = process.env.EMAIL_FROM;
  if (!key || !configured) return { ok: false, reason: "not_configured", detail: "RESEND_API_KEY or EMAIL_FROM is not set" };

  // Show the business's name as the sender, on our verified address. Replies still go to the business.
  const from = `${oneLine(m.fromName, 60) || "QuoteCraft"} <${addressOf(configured)}>`;
  let res: Response;
  try {
    res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: [m.to],
        reply_to: m.replyTo,
        subject: m.subject,
        html: m.html,
        text: m.text,
        ...(m.attachment ? { attachments: [{ filename: m.attachment.filename, content: m.attachment.content.toString("base64") }] } : {}),
      }),
    });
  } catch (e) {
    return { ok: false, reason: "rejected", detail: `network error: ${e instanceof Error ? e.message : "unknown"}` };
  }
  if (res.ok) return { ok: true };

  const body = (await res.text().catch(() => "")).slice(0, 300);
  if (res.status === 429) return { ok: false, reason: "rate_limited", detail: body };
  if (res.status === 403 && /only send testing emails|your own email address/i.test(body)) return { ok: false, reason: "sandbox_recipient", detail: body };
  if (res.status === 403 && /not verified|verify your domain/i.test(body)) return { ok: false, reason: "domain_unverified", detail: body };
  return { ok: false, reason: "rejected", detail: `HTTP ${res.status}: ${body}` };
}
