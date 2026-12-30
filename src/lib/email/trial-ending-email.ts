import { oneLine } from "./document-email";
import { WHAT_STAYS_YOURS, whatChangesOnFree } from "@/lib/billing/free-plan-text";
import { C, FONT, ctaButton, emailFrame, escapeHtml, fineLines, para } from "./templates";

const bullets = (items: string[]) =>
  `<ul style="margin:0 0 16px;padding-left:20px;font:400 15px/1.65 ${FONT};color:${C.ink2};">${items.map((t) => `<li style="margin:0 0 4px;">${escapeHtml(t)}</li>`).join("")}</ul>`;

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
  const intro = `Your free trial of QuoteCraft AI has ${left} left. It ends on ${d.endsOnLabel}.`;
  const changesIntro = "If you do not subscribe, your account moves to the Free plan. What changes:";
  const staysIntro = "What stays yours either way:";
  const proPara = `Pro is ₹${d.priceInr} a month (prices may be shown without GST): unlimited new documents, more AI drafts and up to 20 repeating invoices. You are only charged if you choose to subscribe, and you can cancel any time.`;
  const changes = whatChangesOnFree();
  const list = (items: string[]) => items.map((t) => `  - ${t}`);
  const text = [intro, "", changesIntro, ...list(changes), "", staysIntro, ...list(WHAT_STAYS_YOURS), "", proPara, "", `See plans: ${d.url}`, "", "You get this once, because your free trial is about to end. We will not email you about it again."].join("\n");
  const html = emailFrame({
    title: subject,
    preheader: intro,
    brand: "QuoteCraft",
    eyebrow: "YOUR FREE TRIAL",
    body: [
      `<h1 style="margin:0 0 16px;font:800 24px/1.3 Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;letter-spacing:-0.02em;color:#17140F;">Your free trial ends on ${escapeHtml(d.endsOnLabel)}</h1>`,
      para(intro),
      para(changesIntro),
      bullets(changes),
      para(staysIntro),
      bullets(WHAT_STAYS_YOURS),
      para(proPara),
      ctaButton("See plans", d.url),
      fineLines(["You get this once, because your free trial is about to end. We will not email you about it again."]),
    ].join("\n      "),
    footer: "A notification from QuoteCraft AI to the owner of this account. Only you receive it.",
  });
  return { subject, text, html };
}
