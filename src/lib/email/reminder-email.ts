import { oneLine } from "./document-email";
import { amountCard, ctaButton, emailFrame, fineLines, linkFallback, para, quoteBox, shareLogoUrl } from "./templates";

/**
 * The payment reminder a business sends to ITS client about an unpaid invoice. Written from the business to the
 * client, in a polite tone whether the invoice is late or not yet due. Same rules as the document email: inline
 * styles only, everything a user typed is escaped, the subject is one line, and the only QuoteCraft mention is a
 * small footer line. No PDF is attached: the private link opens the invoice, where the client can download it.
 */

export interface ReminderEmailInput {
  businessName: string;
  /** "Invoice" or "Tax invoice". */
  docLabel: string;
  number: string | null;
  clientName: string;
  /** What is still owed, already formatted, e.g. "₹62,100.00". */
  balance: string;
  /** Due date already formatted, or null when the invoice has none. */
  dueLabel: string | null;
  /** Whole days past the due date (0 or less: not late). */
  daysOverdue: number;
  /** The sender's own words, optional. Plain text. */
  message: string;
  url: string;
  replyTo: string;
  /** The business's own accent colour ("#RRGGBB"); missing = the QuoteCraft default look. */
  accent?: string | null;
  /** True when the business has a logo: it is then shown at the top of the card, loaded from the share link. */
  hasLogo?: boolean;
  /**
   * Which automatic reminder this is (1, 2 or 3). Only the automatic schedule sets it: 1 is the friendly first
   * reminder, 2 is firmer, 3 is the last one. Manual and batch reminders leave it out and keep the usual wording.
   */
  stage?: 1 | 2 | 3;
}

export function reminderSubject(i: Pick<ReminderEmailInput, "businessName" | "docLabel" | "number" | "daysOverdue" | "stage">): string {
  const what = i.number ? `${i.docLabel} ${i.number}` : i.docLabel;
  const late = i.daysOverdue > 0;
  const lead = late && i.stage === 2 ? "Second reminder" : late && i.stage === 3 ? "Final reminder" : late ? "Payment reminder" : "Friendly reminder";
  return oneLine(`${lead}: ${what} from ${i.businessName}`, 150);
}

export function reminderEmailMessage(i: ReminderEmailInput): { subject: string; text: string; html: string } {
  const subject = reminderSubject(i);
  const business = oneLine(i.businessName);
  const what = i.number ? `${i.docLabel} ${i.number}` : i.docLabel;
  const greeting = `Hi ${oneLine(i.clientName, 80) || "there"},`;
  const timing =
    i.daysOverdue > 0 && i.dueLabel
      ? `was due on ${i.dueLabel} (${i.daysOverdue} day${i.daysOverdue === 1 ? "" : "s"} ago)`
      : i.dueLabel
        ? `is due on ${i.dueLabel}`
        : "is still open";
  // Tone by stage. Fixed wording written here, never generated, and never a threat: no fees, no legal claims.
  const late = i.daysOverdue > 0 && !!i.dueLabel;
  const intro =
    late && i.stage === 2
      ? `We have not yet received payment for ${what} from ${business}. It ${timing}, and ${i.balance} is still unpaid. Could you please arrange payment at your earliest convenience, or reply to let us know if something is holding it up?`
      : late && i.stage === 3
        ? `This is the final reminder from ${business} about ${what}, which ${timing}. ${i.balance} is still outstanding. Please arrange payment now, or reply to this email today so we can agree a date together.`
        : `This is a friendly reminder from ${business} that ${what} ${timing}. The amount still to be paid is ${i.balance}.`;
  const ignore = "If you have already paid, thank you, and please ignore this message.";
  const personal = i.message.trim();
  const replyLine = `Questions? Just reply to this email and it will reach ${business} at ${i.replyTo}.`;
  const small = "Sent with QuoteCraft AI on behalf of " + business + ". Anyone with the link can open it, so please do not forward it.";
  const trustLine = `Not sure this is genuine? Contact ${business} directly at ${i.replyTo} before you pay anything.`;

  const text = [greeting, "", intro, "", ...(personal ? [personal, ""] : []), `Balance due: ${i.balance}`, ...(i.dueLabel ? [`Due date: ${i.dueLabel}`] : []), "", `View ${what}: ${i.url}`, "", ignore, replyLine, trustLine, "", small].join("\n");

  const bill = amountCard({
    eyebrow: what,
    amount: i.balance,
    amountLabel: "Balance due",
    pill: late ? { text: `${i.daysOverdue} day${i.daysOverdue === 1 ? "" : "s"} overdue`, tone: "warn" } : i.dueLabel ? { text: `Due ${i.dueLabel}`, tone: "neutral" } : undefined,
    rows: i.dueLabel ? [["Due date", i.dueLabel]] : [],
  });

  const html = emailFrame({
    accent: i.accent,
    logoUrl: i.hasLogo ? shareLogoUrl(i.url) : null,
    title: subject,
    preheader: intro,
    brand: business,
    eyebrow: "PAYMENT REMINDER",
    body: [
      para(greeting, "lead", 10),
      para(intro, "body", 20),
      personal ? quoteBox(personal, i.accent) : "",
      bill,
      ctaButton("View " + what, i.url, i.accent),
      linkFallback(i.url, i.accent),
      para(ignore, "body", 16),
      fineLines([replyLine, trustLine]),
    ].join("\n      "),
    footer: small,
  });

  return { subject, text, html };
}
