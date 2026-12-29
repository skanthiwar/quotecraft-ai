import {
  MoneyError,
  calculateQuote,
  parseMoney,
  parseScaled,
  type Discount,
  type QuoteInput,
  type QuoteResult,
  type TaxConfig,
} from "@/lib/money";
import { isUnitCode } from "./units";

/** What the form holds: everything is a string, exactly as the user typed it. */
export interface LineForm {
  id: string;
  description: string;
  quantity: string;
  unitPrice: string; // in major units, e.g. "45000" or "499.99"
  /** HSN (goods) or SAC (services) code. Optional; printed on the PDF. */
  hsn?: string;
  /** Unit of measure (a GST unit code such as NOS or KGS). Optional; printed after the quantity. */
  unit?: string;
  /** This line's own GST rate in percent, e.g. "5". Blank means the document's rate. Needs GST on. */
  taxRate?: string;
}

export interface QuoteForm {
  currency: string;
  lines: LineForm[];
  discountKind: "none" | "percent" | "fixed";
  discountValue: string;
  taxKind: "none" | "gst_intra" | "gst_inter";
  gstRatePercent: string; // "18"
}

export interface FieldErrors {
  lines: Record<string, { quantity?: string; unitPrice?: string; hsn?: string; unit?: string; taxRate?: string }>;
  discount?: string;
  tax?: string;
  general?: string;
}

export type FormOutcome =
  | { ok: true; input: QuoteInput; result: QuoteResult }
  | { ok: false; errors: FieldErrors };

// A blank box counts as zero so totals stay visible while the user is typing.
const orZero = (s: string) => (s.trim() === "" ? "0" : s);

/** Turns engine errors into plain advice for the person typing. */
function message(e: unknown): string {
  if (!(e instanceof MoneyError)) return "Something is wrong with this value";
  const m = e.message;
  if (m.startsWith("Invalid ")) return "Use numbers only, with no commas or symbols. For example 4500 or 4500.50.";
  const places = /at most (\d+) decimal places/.exec(m);
  if (places) return `Use at most ${places[1]} decimal place${places[1] === "1" ? "" : "s"}.`;
  if (m === "Amount is too large") return "That amount is too large.";
  return m;
}

export function computeQuoteForm(form: QuoteForm): FormOutcome {
  const errors: FieldErrors = { lines: {} };

  const lines: QuoteInput["lines"] = [];
  for (const l of form.lines) {
    const lineErrors: { quantity?: string; unitPrice?: string; hsn?: string; unit?: string; taxRate?: string } = {};
    let unitPrice = 0n;
    try {
      unitPrice = parseMoney(orZero(l.unitPrice), form.currency);
    } catch (e) {
      lineErrors.unitPrice = message(e);
    }
    try {
      parseScaled(orZero(l.quantity), 3, "quantity");
    } catch (e) {
      lineErrors.quantity = message(e);
    }
    const hsn = (l.hsn ?? "").trim();
    if (hsn && !/^(\d{4}|\d{6}|\d{8})$/.test(hsn)) lineErrors.hsn = "An HSN or SAC code has 4, 6 or 8 digits.";
    const unit = (l.unit ?? "").trim();
    if (unit && !isUnitCode(unit)) lineErrors.unit = "Choose a unit from the list, or leave it blank.";
    let rateBps: number | undefined;
    const rate = (l.taxRate ?? "").trim();
    if (rate && form.taxKind !== "none") {
      try {
        rateBps = Number(parseScaled(rate, 2, "tax rate"));
        if (rateBps > 10_000) throw new MoneyError("The rate must be between 0 and 100.");
      } catch (e) {
        lineErrors.taxRate = e instanceof MoneyError && e.message.startsWith("The rate") ? e.message : message(e);
        rateBps = undefined;
      }
    }
    if (Object.keys(lineErrors).length > 0) errors.lines[l.id] = lineErrors;
    lines.push({ id: l.id, quantity: orZero(l.quantity), unitPrice, ...(rateBps !== undefined ? { rateBps } : {}) });
  }

  let discount: Discount = { kind: "none" };
  try {
    if (form.discountKind === "percent") {
      discount = { kind: "percent", bps: Number(parseScaled(orZero(form.discountValue), 2, "discount")) };
    } else if (form.discountKind === "fixed") {
      discount = { kind: "fixed", amount: parseMoney(orZero(form.discountValue), form.currency) };
    }
  } catch (e) {
    errors.discount = message(e);
  }

  let tax: TaxConfig = { kind: "none" };
  try {
    if (form.taxKind !== "none") {
      const rateBps = Number(parseScaled(orZero(form.gstRatePercent), 2, "tax rate"));
      tax = { kind: form.taxKind, rateBps };
    }
  } catch (e) {
    errors.tax = message(e);
  }

  if (Object.keys(errors.lines).length > 0 || errors.discount || errors.tax) {
    return { ok: false, errors };
  }

  const input: QuoteInput = { lines, discount, tax };
  try {
    return { ok: true, input, result: calculateQuote(input) };
  } catch (e) {
    return { ok: false, errors: { lines: {}, general: message(e) } };
  }
}
