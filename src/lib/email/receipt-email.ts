import { oneLine } from "./document-email";
import { amountCard, emailFrame, fineLines, para, quoteBox } from "./templates";

/**
 * The receipt a business emails to ITS client after recording a payment. Short and warm: it confirms what was received,
 * says what is still owed (or that the invoice is paid in full), and attaches the receipt PDF. Same rules as the other
 * emails: inline styles only, everything a user typed is escaped, the subject is one line. No private link is needed.
 */
export interface ReceiptEmailInput {
  businessName: string;
  clientName: string;
  receiptNumber: string;
  /** "Invoice INV-2026-0002", or "your invoice" when it has no number. */
  invoiceLabel: string;
  /** Already formatted, e.g. "₹50,000.00". */
  amount: string;
  /** Already formatted, e.g. "28 Dec 2026". */
  paidOn: string;
  methodLabel: string;
  /** What is still owed after this payment, already formatted, or null when nothing is. */
  balanceAfter: string | null;
  /** The sender's own words, optional. */
  message: string;
  replyTo: string;
  /** The business's own accent colour ("#RRGGBB"); missing = the QuoteCraft default look. */
  accent?: string | null;
}

export function receiptEmailMessage(i: ReceiptEmailInput): { subject: string; text: string; html: string } {
  const business = oneLine(i.businessName);
  const subject = oneLine(`Payment received: receipt ${i.receiptNumber} from ${business}`, 150);
  const greeting = `Hi ${oneLine(i.clientName, 80) || "there"},`;
  const intro = `Thank you. ${business} has received your payment of ${i.amount} on ${i.paidOn} for ${i.invoiceLabel}. Your receipt ${i.receiptNumber} is attached.`;
  const status = i.balanceAfter ? `The amount still to be paid on this invoice is ${i.balanceAfter}.` : "This invoice is now paid in full.";
  const personal = i.message.trim();
  const replyLine = `Questions? Just reply to this email and it will reach ${business} at ${i.replyTo}.`;
  const small = `Sent with QuoteCraft AI on behalf of ${business}.`;

  const text = [greeting, "", intro, status, "", ...(personal ? [personal, ""] : []), `Amount received: ${i.amount}`, `Date: ${i.paidOn}`, `Paid by: ${i.methodLabel}`, `Receipt: ${i.receiptNumber}`, ...(i.balanceAfter ? [`Balance due: ${i.balanceAfter}`] : []), "", replyLine, "", small].join("\n");

  const bill = amountCard({
    eyebrow: `Receipt ${i.receiptNumber}`,
    amount: i.amount,
    amountLabel: "Amount received",
    pill: i.balanceAfter ? { text: `${i.balanceAfter} still to be paid`, tone: "warn" } : { text: "Paid in full", tone: "good" },
    rows: [["Invoice", i.invoiceLabel.replace(/^Invoice /, "")], ["Date", i.paidOn], ["Paid by", i.methodLabel], ["Receipt", i.receiptNumber], ...(i.balanceAfter ? ([["Balance due", i.balanceAfter]] as [string, string][]) : [])],
  });

  const html = emailFrame({
    accent: i.accent,
    title: subject,
    preheader: intro,
    brand: business,
    eyebrow: "PAYMENT RECEIPT",
    body: [
      para(greeting, "lead", 10),
      para(intro, "body", 8),
      para(status, "body", 20),
      personal ? quoteBox(personal, i.accent) : "",
      bill,
      fineLines([replyLine, "The receipt PDF is attached to this email."]),
    ].join("\n      "),
    footer: small,
  });
  return { subject, text, html };
}
