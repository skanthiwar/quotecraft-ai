/** Plain-language messages for the two ways a credit note can be refused. */
export function creditMessage(reason: "credit_invoice" | "credit_limit") {
  return reason === "credit_invoice"
    ? "Pick the invoice this credit note is for. It must be one of your saved invoices, in the same currency."
    : "Credit notes for one invoice cannot add up to more than the invoice total. Lower this amount or cancel an earlier credit note.";
}
