import { stateCodeOf, stateName } from "./states";

export interface GstSuggestion {
  kind: "gst_intra" | "gst_inter";
  /** Plain-language reason, shown to the user next to the tax setting. */
  reason: string;
}

/**
 * Suggests CGST+SGST (same state) or IGST (different states) by comparing the
 * state codes in the two GSTINs. For services the relevant state is the
 * recipient's, which is what the client's GSTIN gives us. This is only a
 * suggestion: the user can always change it, and it is not tax advice.
 * Returns null when either GSTIN is missing, so nothing is guessed.
 */
export function suggestGstKind(sellerGstin: string | null | undefined, buyerGstin: string | null | undefined): GstSuggestion | null {
  const seller = stateCodeOf(sellerGstin);
  const buyer = stateCodeOf(buyerGstin);
  if (!seller || !buyer) return null;
  if (seller === buyer) {
    return { kind: "gst_intra", reason: `Both GSTINs are in ${stateName(seller)}, so CGST + SGST applies.` };
  }
  return {
    kind: "gst_inter",
    reason: `Your GSTIN is in ${stateName(seller)} and the client's is in ${stateName(buyer)}, so IGST applies.`,
  };
}
