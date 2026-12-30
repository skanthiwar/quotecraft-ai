import { amountCard, ctaButton, emailFrame, fineLines, linkFallback, para, quoteBox, shareLogoUrl } from "./templates";

/**
 * The email a business sends to ITS client with a quotation, invoice or credit note. It is written from the
 * business to the client, so it carries the business name, not QuoteCraft's: the only mention of QuoteCraft is a
 * small line at the bottom. Inline styles and tables only, like our other emails (many mail apps ignore the rest).
 * Everything that comes from a user is escaped, and the subject can never contain a line break.
 */

export interface DocumentEmailInput {
  businessName: string;
  /** "Invoice", "Tax invoice", "Quotation" or "Credit note". */
  docLabel: string;
  number: string | null;
  clientName: string;
  /** Already formatted for display, e.g. { label: "Balance due", value: "₹23,600.00" }. */
  facts: { label: string; value: string }[];
  /** The sender's own words, optional. Plain text. */
  message: string;
  /** The private share link. */
  url: string;
  /** Where replies will go, so the client knows who they are writing to. */
  replyTo: string;
  /** The business's own accent colour ("#RRGGBB"); missing = the QuoteCraft default look. */
  accent?: string | null;
  /** True when the business has a logo: it is then shown at the top of the card, loaded from the share link. */
  hasLogo?: boolean;
  /** True when a PDF is attached. */
  hasPdf: boolean;
}

/** One line, no control characters, capped: safe for a subject or a display name. */
export const oneLine = (s: string, max = 120) => s.replace(/[\u0000-\u001f\u007f<>"]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

export function documentEmailSubject(i: Pick<DocumentEmailInput, "businessName" | "docLabel" | "number">): string {
  const what = i.number ? `${i.docLabel} ${i.number}` : i.docLabel;
  return oneLine(`${what} from ${i.businessName}`, 150);
}

export function documentEmailMessage(i: DocumentEmailInput): { subject: string; text: string; html: string } {
  const subject = documentEmailSubject(i);
  const business = oneLine(i.businessName);
  const what = i.number ? `${i.docLabel} ${i.number}` : i.docLabel;
  const greeting = `Hi ${oneLine(i.clientName, 80) || "there"},`;
  const intro = `${business} has sent you ${/^[aeiou]/i.test(i.docLabel) ? "an" : "a"} ${i.docLabel.toLowerCase()}${i.number ? ` (${i.number})` : ""}.`;
  const personal = i.message.trim();
  const pdfLine = i.hasPdf ? "The PDF is attached, and you can also view it online with the button below." : "You can view it online with the button below.";
  const replyLine = `Questions? Just reply to this email and it will reach ${business} at ${i.replyTo}.`;
  const small = "Sent with QuoteCraft AI on behalf of " + business + ". Anyone with the link can open it, so please do not forward it.";
  const trustLine = `Not expecting this, or not sure it is genuine? Contact ${business} directly at ${i.replyTo} before you pay anything.`;

  const text = [
    greeting,
    "",
    intro,
    "",
    ...(personal ? [personal, ""] : []),
    ...i.facts.map((f) => `${f.label}: ${f.value}`),
    ...(i.facts.length ? [""] : []),
    pdfLine,
    `View ${what}: ${i.url}`,
    "",
    replyLine,
    trustLine,
    "",
    small,
  ].join("\n");

  // The bill block: the one amount that matters in large type (what is still owed if that is shown, else the first figure), the rest as rows.
  const primary = i.facts.find((f) => f.label === "Balance due") ?? i.facts[0];
  const rest = i.facts.filter((f) => f !== primary).map((f): [string, string] => [f.label, f.value]);
  const bill = primary ? amountCard({ eyebrow: what, amount: primary.value, amountLabel: primary.label, rows: rest }) : "";

  const html = emailFrame({
    accent: i.accent,
    logoUrl: i.hasLogo ? shareLogoUrl(i.url) : null,
    title: subject,
    preheader: intro,
    brand: business,
    eyebrow: i.docLabel.toUpperCase(),
    body: [
      para(greeting, "lead", 10),
      para(intro, "body", 20),
      personal ? quoteBox(personal, i.accent) : "",
      bill,
      para(pdfLine, "body", 18),
      ctaButton("View " + what, i.url, i.accent),
      linkFallback(i.url, i.accent),
      fineLines([replyLine, trustLine]),
    ].join("\n      "),
    footer: small,
  });

  return { subject, text, html };
}
