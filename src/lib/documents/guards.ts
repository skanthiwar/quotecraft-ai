import { parseScaled } from "@/lib/money";

/** Why a document cannot be marked Sent or Paid yet, in plain words, or null when it is complete enough to issue. */
export function issueProblem(type: string, content: unknown, totalMinor: bigint | null): string | null {
  const c = (content ?? {}) as { clientName?: unknown; form?: { lines?: { quantity?: unknown; description?: unknown }[] } };
  if (typeof c.clientName !== "string" || c.clientName.trim() === "") return "Add the client's name before you send this.";
  if (type === "proposal") return null;
  const lines = c.form?.lines ?? [];
  for (const [i, l] of lines.entries()) {
    let qty = 0n;
    try {
      qty = parseScaled(String(l.quantity ?? "").trim() === "" ? "0" : String(l.quantity), 3, "quantity");
    } catch {
      qty = 0n;
    }
    if (qty <= 0n) return `Line ${i + 1} has no quantity. Enter a quantity above zero, or remove the line.`;
  }
  if (totalMinor === null || totalMinor <= 0n) return "The total is zero. Add a price, or lower the discount, before you send this.";
  return null;
}

export const issueMessage = (why: string) => why;

/**
 * Whether the content of a document may still be edited. An accepted or declined quotation is what the client answered, and an
 * invoice that is paid, cancelled or has payments against it is a record of money: change those by making a new document,
 * a credit note, or by moving the status back to Draft first (for a quotation).
 */
export function editLockedReason(type: string, status: string, hasPayments: boolean): string | null {
  if (type === "quotation" && (status === "accepted" || status === "declined")) {
    return "This quotation has been answered, so its prices are locked. Make a new quotation, or mark this one as Draft first if you really need to change it.";
  }
  if (type === "invoice" && (status === "paid" || status === "void")) {
    return "This invoice is " + (status === "paid" ? "paid" : "cancelled") + ", so it cannot be edited. Use a credit note to correct it, or make a new invoice.";
  }
  if (type === "invoice" && hasPayments) {
    return "Payments are recorded against this invoice, so it cannot be edited. Use a credit note to correct it.";
  }
  return null;
}
