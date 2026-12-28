import { oneLine } from "./document-email";
import { amountCard, ctaButton, emailFrame, fineLines, para } from "./templates";

/**
 * The note QuoteCraft sends to the OWNER when a client says they have paid. It is a claim, so the wording says so: check your
 * account before recording it. Everything the client typed is escaped and the subject can never contain a line break.
 */
export interface PaidNoticeEmailInput {
  /** What the client typed. */
  payerName: string;
  clientName: string;
  number: string | null;
  /** Already formatted amount and date, e.g. "₹23,600.00" and "28 Dec 2026". */
  amount: string;
  paidOn: string;
  reference: string;
  /** The owner's own page for this invoice. */
  url: string;
}

export function paidNoticeEmailMessage(i: PaidNoticeEmailInput): { subject: string; text: string; html: string } {
  const what = i.number ? `invoice ${i.number}` : "an invoice";
  const who = oneLine(i.clientName, 80) || "Your client";
  const subject = oneLine(`${who} says they paid ${what}`, 150);
  const name = oneLine(i.payerName, 120);
  const ref = oneLine(i.reference, 60);
  const line = `${name} (for ${who}) says they paid ${i.amount} on ${i.paidOn} for ${what}.`;
  const text = [line, ...(ref ? [`Their reference: ${ref}`] : []), "", `Open it: ${i.url}`, "", "This is only their word. Nothing has been marked paid. Please check your bank or UPI account, then record the payment or dismiss the notice. Reminders for this invoice are paused for a few days."].join("\n");
  const html = emailFrame({
    title: subject,
    preheader: line,
    brand: "QuoteCraft",
    eyebrow: "PAYMENT NOTICE",
    body: [
      para(`${who} says they paid ${what}`, "lead", 8),
      para(line, "body", 20),
      amountCard({ eyebrow: i.number ? `Invoice ${i.number}` : "Invoice", amount: i.amount, amountLabel: "Amount they say they paid", pill: { text: "Not yet confirmed by you", tone: "warn" }, rows: [["Date they gave", i.paidOn], ...(ref ? ([["Their reference", ref]] as [string, string][]) : [])] }),
      ctaButton("Open the invoice", i.url),
      fineLines(["This is only their word. Nothing has been marked paid. Please check your bank or UPI account, then record the payment or dismiss the notice. Reminders for this invoice are paused for a few days."]),
    ].join("\n      "),
    footer: "A notification from QuoteCraft AI to the owner of this account. Only you receive it.",
  });
  return { subject, text, html };
}
