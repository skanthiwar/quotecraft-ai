import {
  MoneyError,
  calculateQuote,
  parseMoney,
  parseRate,
  parseScaled,
  toInrMinor,
  type Discount,
  type QuoteInput,
  type QuoteResult,
  type TaxConfig,
} from "@/lib/money";
import { isValidIsoDate } from "@/lib/dates";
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
  /** Printed under the totals. Plain text; never part of any amount. */
  taxNote?: string;
  /** Rupees for one unit of `currency`, typed by the owner ("83.25"). Only used when currency is not INR. */
  fxRate?: string;
  /** The date that rate applies to (an ISO date). Optional. */
  fxDate?: string;
}

export interface FieldErrors {
  lines: Record<string, { quantity?: string; unitPrice?: string; hsn?: string; unit?: string; taxRate?: string }>;
  discount?: string;
  tax?: string;
  fx?: string;
  fxDate?: string;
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

  const rate = (form.fxRate ?? "").trim();
  if (form.currency !== "INR" && rate) {
    try {
      parseRate(rate);
    } catch (e) {
      errors.fx = e instanceof MoneyError ? e.message : "Enter the rate as a plain number, like 83.25.";
    }
  }
  const rateDate = (form.fxDate ?? "").trim();
  if (form.currency !== "INR" && rateDate && !isValidIsoDate(rateDate)) errors.fxDate = "Enter a valid date.";

  if (Object.keys(errors.lines).length > 0 || errors.discount || errors.tax || errors.fx || errors.fxDate) {
    return { ok: false, errors };
  }

  const input: QuoteInput = { lines, discount, tax };
  try {
    return { ok: true, input, result: calculateQuote(input) };
  } catch (e) {
    return { ok: false, errors: { lines: {}, general: message(e) } };
  }
}

/**
 * The rupee value of a foreign-currency total at the rate the owner typed, or null when there is nothing to show
 * (the document is in rupees, no rate was typed, or the rate is not valid). Always worked out here, never by the browser.
 */
export function inrValue(form: QuoteForm, total: bigint): { rate: bigint; inr: bigint; date: string | null } | null {
  const text = (form.fxRate ?? "").trim();
  if (form.currency === "INR" || !text || total < 0n) return null;
  try {
    const rate = parseRate(text);
    const date = (form.fxDate ?? "").trim();
    return { rate, inr: toInrMinor(total, form.currency, rate), date: date && isValidIsoDate(date) ? date : null };
  } catch {
    return null;
  }
}

/**
 * The same form without its exchange rate and rate date. A rate belongs to one date, so a document made FROM another
 * (a copy, an invoice from a quotation, a repeating invoice, a template) must be given a fresh one by the owner,
 * never silently inherit an old one. Credit notes are the exception: they keep their invoice's rate.
 */
export function withoutRate<T extends QuoteForm>(form: T): T {
  const { fxRate: _r, fxDate: _d, ...rest } = form;
  void _r;
  void _d;
  return rest as T;
}
