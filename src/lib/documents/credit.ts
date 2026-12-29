/** Plain-language messages for the two ways a credit note can be refused. */
export function creditMessage(reason: "credit_invoice" | "credit_limit") {
  return reason === "credit_invoice"
    ? "Pick the invoice this credit note is for. It must be one of your issued invoices (not a draft), in the same currency."
    : "Credit notes for one invoice cannot add up to more than the invoice total. Lower this amount or cancel an earlier credit note.";
}

/** Shown when someone tries to delete an invoice or credit note that already has a number. */
export const numberedDeleteMessage =
  "This document already has a number, so it cannot be deleted: GST expects invoice numbers to run without gaps. Mark it as Cancelled instead; the number stays and shows as cancelled.";

/** Shown when the currency of a sent document, or one with payments, credit notes or a client reply, is changed. */
export const currencyLockedMessage =
  "The currency cannot be changed now: this document has been sent, or has payments, credit notes or a reply from your client. Make a new document in the other currency instead.";

/** Shown when an invoice or credit note cannot be numbered because the financial-year series is used up. */
export const seriesFullMessage =
  "This financial year's invoice numbers have run out (9,999 is the most GST allows in one series). Ask your accountant how to start a new series.";
