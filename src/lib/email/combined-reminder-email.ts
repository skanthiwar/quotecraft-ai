import { oneLine } from "./document-email";
import { accentLink, amountCard, C, emailFrame, escapeHtml, FONT, fineLines, para } from "./templates";

/**
 * ONE reminder to a client that lists ALL their unpaid invoices in one currency: each with its due date and balance and its
 * own private link, plus the total. Written from the business to the client, polite whether late or not. Same rules as the
 * single reminder: inline styles only, everything a user typed is escaped, the subject is one line, and QuoteCraft is
 * mentioned only in a small footer line. The total is added up by the server (never typed) and passed in already formatted.
 */
export interface CombinedReminderItem {
  /** "INV-2026-0002", or "Invoice" when it has no number. */
  label: string;
  /** Already formatted balance, e.g. "₹62,100.00". */
  balance: string;
  /** Due date already formatted, or null when the invoice has none. */
  dueLabel: string | null;
  /** Whole days past the due date (0 or less: not late). */
  daysOverdue: number;
  url: string;
}

export interface CombinedReminderInput {
  businessName: string;
  clientName: string;
  items: CombinedReminderItem[];
  /** Everything still owed across these invoices, already formatted. */
  total: string;
  replyTo: string;
  /** The business's own accent colour ("#RRGGBB"); missing = the QuoteCraft default look. */
  accent?: string | null;
}

/** From this many days late, the oldest invoice makes the whole reminder firmer (still polite). */
export const FIRM_AFTER_DAYS = 30;

const timing = (i: CombinedReminderItem) => (i.daysOverdue > 0 && i.dueLabel ? `due ${i.dueLabel} (${i.daysOverdue} day${i.daysOverdue === 1 ? "" : "s"} ago)` : i.dueLabel ? `due ${i.dueLabel}` : "still open");

export function combinedReminderSubject(i: Pick<CombinedReminderInput, "businessName" | "items">): string {
  const late = i.items.some((x) => x.daysOverdue > 0);
  return oneLine(`${late ? "Payment reminder" : "Friendly reminder"}: ${i.items.length} invoices from ${i.businessName}`, 150);
}

export function combinedReminderMessage(i: CombinedReminderInput): { subject: string; text: string; html: string } {
  const subject = combinedReminderSubject(i);
  const business = oneLine(i.businessName);
  const greeting = `Hi ${oneLine(i.clientName, 80) || "there"},`;
  // Tone follows how late things are. Fixed wording written here, never generated, and never a threat: no fees, no legal claims.
  const lateItems = i.items.filter((x) => x.daysOverdue > 0 && !!x.dueLabel);
  const oldest = lateItems.reduce((n, x) => Math.max(n, x.daysOverdue), 0);
  const intro =
    oldest >= FIRM_AFTER_DAYS
      ? `We have not yet received payment for ${i.items.length} invoices from ${business}. ${lateItems.length} of them ${lateItems.length === 1 ? "is" : "are"} past the due date, the oldest by ${oldest} days, and ${i.total} is still unpaid in all. Could you please arrange payment at your earliest convenience, or reply to let us know if something is holding it up?`
      : lateItems.length > 0
        ? `This is a payment reminder from ${business} about ${i.items.length} invoices that are still unpaid. ${lateItems.length} of them ${lateItems.length === 1 ? "is" : "are"} past the due date. The total still to be paid is ${i.total}.`
        : `This is a friendly reminder from ${business} about ${i.items.length} invoices that are still unpaid. The total still to be paid is ${i.total}.`;
  const ignore = "If you have already paid any of these, thank you, and please ignore those lines.";
  const replyLine = `Questions? Just reply to this email and it will reach ${business} at ${i.replyTo}.`;
  const small = `Sent with QuoteCraft AI on behalf of ${business}. Anyone with a link can open that invoice, so please do not forward this email.`;
  const trustLine = `Not sure this is genuine? Contact ${business} directly at ${i.replyTo} before you pay anything.`;

  const text = [
    greeting,
    "",
    intro,
    "",
    ...i.items.flatMap((x) => [`${oneLine(x.label, 60)}: ${x.balance}, ${timing(x)}`, `View: ${x.url}`, ""]),
    `Total still to be paid: ${i.total}`,
    "",
    ignore,
    replyLine,
    trustLine,
    "",
    small,
  ].join("\n");

  const rows = i.items
    .map((x, n) => {
      const url = escapeHtml(x.url);
      const late = x.daysOverdue > 0 && !!x.dueLabel;
      return `<tr>
        <td style="padding:12px 0;${n ? `border-top:1px solid ${C.border};` : ""}font:700 14px/1.4 ${FONT};color:${C.ink};"><a href="${url}" target="_blank" style="color:${accentLink(i.accent)};text-decoration:none;">${escapeHtml(oneLine(x.label, 60))}</a><br><span style="font:400 13px/1.4 ${FONT};color:${late ? C.warningInk : C.ink3};">${escapeHtml(timing(x))}</span></td>
        <td align="right" valign="top" style="padding:12px 0 12px 12px;${n ? `border-top:1px solid ${C.border};` : ""}font:700 15px/1.4 ${FONT};color:${C.ink};">${escapeHtml(x.balance)}</td>
      </tr>`;
    })
    .join("");
  const total = amountCard({ eyebrow: `${i.items.length} unpaid invoices`, amount: i.total, amountLabel: "Total still to be paid" });

  const html = emailFrame({
    accent: i.accent,
    title: subject,
    preheader: intro,
    brand: business,
    eyebrow: "PAYMENT REMINDER",
    body: [
      para(greeting, "lead", 10),
      para(intro, "body", 20),
      total,
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;border-top:1px solid ${C.border};border-bottom:1px solid ${C.border};">${rows}</table>`,
      para("Tap an invoice number above to open it and download the PDF.", "body", 14),
      para(ignore, "body", 16),
      fineLines([replyLine, trustLine]),
    ].join("\n      "),
    footer: small,
  });
  return { subject, text, html };
}
