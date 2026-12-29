/**
 * The currencies a document can be made in. Adding one is a one-line change here (and nowhere else): the form,
 * the saved-document check and the client default all read this list.
 */
export const CURRENCIES = [
  { code: "INR", name: "Indian rupee", locale: "en-IN" },
  { code: "USD", name: "US dollar", locale: "en-US" },
  { code: "EUR", name: "Euro", locale: "en-IE" },
  { code: "GBP", name: "Pound sterling", locale: "en-GB" },
  { code: "AED", name: "UAE dirham", locale: "en-AE" },
  { code: "AUD", name: "Australian dollar", locale: "en-US" },
  { code: "CAD", name: "Canadian dollar", locale: "en-US" },
  { code: "SGD", name: "Singapore dollar", locale: "en-US" },
] as const;

export type CurrencyCode = (typeof CURRENCIES)[number]["code"];

export const CURRENCY_CODES = CURRENCIES.map((c) => c.code) as [CurrencyCode, ...CurrencyCode[]];

export function isCurrencyCode(v: unknown): v is CurrencyCode {
  return typeof v === "string" && CURRENCIES.some((c) => c.code === v);
}

/**
 * Digit grouping follows the currency: lakhs for rupees, thousands for the others. Display only. The dollar currencies use the US style on purpose: it prints A$, CA$ and SGD,
 * so a client can tell them from US dollars (a plain "$" for all four would be ambiguous on an invoice).
 */
export function localeForCurrency(currency: string): string {
  return CURRENCIES.find((c) => c.code === currency)?.locale ?? "en-IN";
}

/** The one-tap wording for the "Tax note" box on a foreign-currency document. The owner can edit or clear it. */
export const EXPORT_TAX_NOTE = "Supply meant for export under LUT without payment of IGST.";
