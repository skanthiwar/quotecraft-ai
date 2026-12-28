import { oneLine } from "./document-email";
import { ctaButton, emailFrame, escapeHtml, fineLines, para } from "./templates";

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

export function trialEndingMessage(d: TrialEndingData): { subject: string; text: string; html: string } {
  const left = d.daysLeft === 1 ? "1 day" : `${d.daysLeft} days`;
  const subject = oneLine(`Your QuoteCraft AI free trial ends on ${d.endsOnLabel}`, 150);
  const paras = [
    `Your free trial of QuoteCraft AI has ${left} left. It ends on ${d.endsOnLabel}.`,
    "Your account and every document stay yours either way, and you can download all your data from Settings at any time.",
    `If you do not subscribe, your account moves to the Free plan: 10 new documents a month, 5 AI drafts and 1 repeating invoice. Pro is ₹${d.priceInr} a month (prices may be shown without GST): unlimited new documents, more AI drafts and up to 20 repeating invoices. You are only charged if you choose to subscribe, and you can cancel any time.`,
  ];
  const text = [...paras.flatMap((p) => [p, ""]), `See plans: ${d.url}`, "", "You get this once, because your free trial is about to end. We will not email you about it again."].join("\n");
  const html = emailFrame({
    title: subject,
    preheader: paras[0],
    brand: "QuoteCraft",
    eyebrow: "YOUR FREE TRIAL",
    body: [
      `<h1 style="margin:0 0 16px;font:800 24px/1.3 Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;letter-spacing:-0.02em;color:#0B1020;">Your free trial ends on ${escapeHtml(d.endsOnLabel)}</h1>`,
      ...paras.map((p) => para(p)),
      ctaButton("See plans", d.url),
      fineLines(["You get this once, because your free trial is about to end. We will not email you about it again."]),
    ].join("\n      "),
    footer: "A notification from QuoteCraft AI to the owner of this account. Only you receive it.",
  });
  return { subject, text, html };
}
