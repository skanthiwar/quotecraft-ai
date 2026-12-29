/**
 * Ready-to-paste text for WhatsApp or SMS that goes with a document's private link. Written here, fixed wording, never generated.
 * Every figure arrives already formatted from saved records; nothing here calculates money. Plain text only, one line per field
 * (a typed name or number can never add extra lines), and no threats, fees or legal claims in a reminder.
 */
export interface ShareMessageSeed {
  kind: "quotation" | "invoice" | "credit_note" | "proposal";
  number: string | null;
  clientName: string;
  business: string;
  /** Already formatted: an invoice's balance, or a quotation / credit note total. Null for a proposal. */
  amount: string | null;
  /** Already formatted: an invoice's due date or a quotation's "valid until". */
  date: string | null;
  /** Whole days past the due date (0 or less: not late). Invoices only. */
  overdueDays: number;
  /** A reminder wording is offered only for an invoice that still has a balance. */
  canRemind: boolean;
}

const line = (s: string, max = 80) => s.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const LABEL = { quotation: "quotation", invoice: "invoice", credit_note: "credit note", proposal: "proposal" } as const;

export function shareMessage(seed: ShareMessageSeed, url: string, mode: "send" | "remind" = "send"): string {
  const who = line(seed.clientName) || "there";
  const biz = line(seed.business);
  const label = LABEL[seed.kind];
  const what = seed.number ? `${label} ${line(seed.number, 40)}` : `the ${label}`;
  const hi = `Hi ${who},`;

  if (mode === "remind" && seed.kind === "invoice" && seed.canRemind) {
    const timing = seed.date ? (seed.overdueDays > 0 ? ` It was due on ${seed.date}.` : ` It is due on ${seed.date}.`) : "";
    return [hi, "", `A gentle reminder about ${what} from ${biz}${seed.amount ? `: ${seed.amount} is still to be paid.` : "."}${timing}`, `You can view it here: ${url}`, "", "If you have already paid, thank you, and please ignore this message."].join("\n");
  }
  if (seed.kind === "invoice") {
    return [hi, "", `Here is ${what} from ${biz}${seed.amount ? ` for ${seed.amount}` : ""}${seed.date ? `, due on ${seed.date}` : ""}.`, `You can view and download it here: ${url}`, "", "Thank you!"].join("\n");
  }
  if (seed.kind === "quotation") {
    return [hi, "", `Here is our ${what}${seed.amount ? ` for ${seed.amount}` : ""}${seed.date ? `, valid until ${seed.date}` : ""}.`, `You can view and download it here: ${url}`, "", "Please let me know if you have any questions."].join("\n");
  }
  if (seed.kind === "credit_note") {
    return [hi, "", `Here is ${what} from ${biz}${seed.amount ? ` for ${seed.amount}` : ""}.`, `You can view and download it here: ${url}`].join("\n");
  }
  return [hi, "", `Here is our proposal from ${biz}.`, `You can read it here: ${url}`, "", "Please let me know what you think."].join("\n");
}

/** Ready-to-paste text for the client portal link. Fixed wording, plain text, one line per field, no threats or claims. */
export function portalMessage(seed: { clientName: string; business: string }, url: string): string {
  const who = line(seed.clientName) || "there";
  return [`Hi ${who},`, "", `Here is a page with your documents from ${line(seed.business)}: quotations to look at, invoices and what is still to pay.`, `You can open each one, and download the PDF, here: ${url}`, "", "Thank you!"].join("\n");
}
