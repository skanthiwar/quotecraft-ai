import { oneLine } from "./document-email";
import { amountCard, ctaButton, emailFrame, fineLines, para, quoteBox } from "./templates";

/**
 * The note QuoteCraft sends to the OWNER when a client accepts or declines a quotation. Plain and short. Everything the
 * client typed (their name, their note) is escaped, and the subject can never contain a line break.
 */
export interface ResponseEmailInput {
  action: "accepted" | "declined";
  /** What the client typed. */
  responderName: string;
  note: string;
  clientName: string;
  /** e.g. "QT-2026-0002" or null. */
  number: string | null;
  title: string;
  /** Already formatted, or null. */
  total: string | null;
  /** The owner's own page for this quotation. */
  url: string;
}

export function responseEmailMessage(i: ResponseEmailInput): { subject: string; text: string; html: string } {
  const verb = i.action === "accepted" ? "accepted" : "declined";
  const what = i.number ? `quotation ${i.number}` : "a quotation";
  const who = oneLine(i.clientName, 80) || "Your client";
  const subject = oneLine(`${who} ${verb} ${what}`, 150);
  const name = oneLine(i.responderName, 120);
  const note = i.note.trim();
  const lines = [`${name} (for ${who}) ${verb} ${what}${i.title ? `: ${oneLine(i.title, 160)}` : ""}.`, ...(i.total ? [`Total: ${i.total}`] : [])];
  const text = [...lines, ...(note ? ["", `Their note: ${note}`] : []), "", `Open it: ${i.url}`, "", "The name is what they typed on the shared page. Please confirm it with them if it matters."].join("\n");
  const accepted = i.action === "accepted";
  const html = emailFrame({
    title: subject,
    preheader: lines[0],
    brand: "QuoteCraft",
    eyebrow: accepted ? "QUOTATION ACCEPTED" : "QUOTATION DECLINED",
    body: [
      para(`${who} ${verb} ${what}`, "lead", 8),
      para(lines[0], "body", 20),
      i.total ? amountCard({ eyebrow: i.number ? `Quotation ${i.number}` : "Quotation", amount: i.total, amountLabel: "Quotation total", pill: { text: accepted ? "Accepted" : "Declined", tone: accepted ? "good" : "warn" } }) : "",
      note ? quoteBox(note) : "",
      ctaButton("Open the quotation", i.url),
      fineLines(["The name is what they typed on the shared page. Please confirm it with them if it matters."]),
    ].join("\n      "),
    footer: "A notification from QuoteCraft AI to the owner of this account. Only you receive it.",
  });
  return { subject, text, html };
}
