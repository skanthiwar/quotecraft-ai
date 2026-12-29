import { expenseCategories } from "@/db/schema/expenses";
import { paymentMethods } from "@/db/schema/payments";
import { isValidGstin } from "@/lib/business/gstin";
import { addDays, isValidIsoDate, todayIst } from "@/lib/dates";
import { MoneyError, parseMoney } from "@/lib/money";
import { CURRENCY_CODES, isCurrencyCode } from "@/lib/money/currencies";
import type { ExpenseCategory } from "@/db/schema/expenses";
import type { PaymentMethod } from "@/db/schema/payments";

/** Everything the form sends, all as typed text. */
export interface ExpenseInput {
  spentOn: unknown;
  amount: unknown;
  gst: unknown;
  category: unknown;
  vendor: unknown;
  vendorGstin: unknown;
  billNumber: unknown;
  method: unknown;
  note: unknown;
  clientId: unknown;
  /** Optional: what the bill said when it was in another currency. Both or neither. */
  originalCurrency?: unknown;
  originalAmount?: unknown;
}

/** The checked expense, amounts already in paise. */
export interface ExpenseData {
  spentOn: string;
  amountMinor: bigint;
  gstMinor: bigint;
  category: ExpenseCategory;
  vendor: string;
  vendorGstin: string | null;
  billNumber: string;
  method: PaymentMethod;
  note: string;
  clientId: string | null;
  /** The bill's own currency and amount (reference only, never added to a total). Both null, or both set. */
  originalCurrency: string | null;
  originalMinor: bigint | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** The earliest date we accept: anything older is a typing slip. */
export const EARLIEST_EXPENSE_DATE = "2000-01-01";

function rupees(raw: string): bigint | "format" {
  try {
    return parseMoney(raw, "INR");
  } catch (e) {
    if (e instanceof MoneyError) return "format";
    throw e;
  }
}

/**
 * Checks what the form sent and turns the amounts into paise. Returns plain-words messages per field.
 * The GST part is whatever the owner typed from the bill: it is only checked, never worked out.
 */
export function parseExpense(raw: unknown): { ok: true; data: ExpenseData } | { ok: false; fields: Record<string, string> } {
  const b = (raw && typeof raw === "object" ? raw : {}) as Partial<ExpenseInput>;
  const fields: Record<string, string> = {};

  const spentOn = text(b.spentOn);
  if (!isValidIsoDate(spentOn)) fields.spentOn = "Enter a valid date.";
  else if (spentOn < EARLIEST_EXPENSE_DATE) fields.spentOn = "That date is too far back. Check the year.";
  else if (spentOn > addDays(todayIst(), 1)) fields.spentOn = "An expense cannot be dated in the future. Add it when it is paid.";

  let amountMinor = 0n;
  const amountText = text(b.amount);
  const a = amountText ? rupees(amountText) : "format";
  if (a === "format") fields.amount = "Use numbers only, with no commas or symbols. For example 5000 or 5000.50.";
  else if (a <= 0n) fields.amount = "Enter an amount greater than zero.";
  else amountMinor = a;

  let gstMinor = 0n;
  const gstText = text(b.gst);
  if (gstText) {
    const g = rupees(gstText);
    if (g === "format") fields.gst = "Use numbers only, with no commas or symbols. For example 180 or 180.50.";
    else if (!fields.amount && g > amountMinor) fields.gst = "The GST part cannot be more than the amount paid.";
    else gstMinor = g;
  }

  const category = text(b.category);
  if (!(expenseCategories as readonly string[]).includes(category)) fields.category = "Choose a category.";
  const method = text(b.method);
  if (!(paymentMethods as readonly string[]).includes(method)) fields.method = "Choose how it was paid.";

  const vendor = text(b.vendor);
  if (vendor.length > 120) fields.vendor = "Keep the vendor name under 120 characters.";
  const billNumber = text(b.billNumber);
  if (billNumber.length > 40) fields.billNumber = "Keep the bill number under 40 characters.";
  const note = text(b.note);
  if (note.length > 200) fields.note = "Keep the note under 200 characters.";

  const gstin = text(b.vendorGstin).toUpperCase();
  if (gstin && !isValidGstin(gstin)) fields.vendorGstin = "This GSTIN is not valid. Check it for typing mistakes.";

  const clientId = text(b.clientId);
  if (clientId && !UUID.test(clientId)) fields.clientId = "Choose a client from the list.";

  // The bill's own currency is a reference note: the rupee amount above is what left the bank and is the only number that counts.
  let originalCurrency: string | null = null;
  let originalMinor: bigint | null = null;
  const oc = text(b.originalCurrency).toUpperCase();
  const oa = text(b.originalAmount);
  if (oc || oa) {
    if (!oc) fields.originalCurrency = "Choose the currency of the bill.";
    else if (oc === "INR") fields.originalCurrency = "The amount above is already in rupees. Leave this empty.";
    else if (!isCurrencyCode(oc)) fields.originalCurrency = `Choose one of: ${CURRENCY_CODES.filter((c) => c !== "INR").join(", ")}.`;
    if (!oa) fields.originalAmount = "Enter the amount on the bill, or clear the currency.";
    else if (!fields.originalCurrency) {
      try {
        const m = parseMoney(oa, oc);
        if (m <= 0n) fields.originalAmount = "Enter an amount greater than zero.";
        else {
          originalCurrency = oc;
          originalMinor = m;
        }
      } catch (err) {
        if (!(err instanceof MoneyError)) throw err;
        fields.originalAmount = "Use numbers only, with no commas or symbols. For example 24 or 24.50.";
      }
    }
  }

  if (Object.keys(fields).length) return { ok: false, fields };
  return {
    ok: true,
    data: {
      spentOn,
      amountMinor,
      gstMinor,
      category: category as ExpenseCategory,
      vendor,
      vendorGstin: gstin || null,
      billNumber,
      method: method as PaymentMethod,
      note,
      clientId: clientId || null,
      originalCurrency,
      originalMinor,
    },
  };
}

/** The fixed date an expense TEMPLATE is checked with (a repeat schedule has no date of its own yet). */
const TEMPLATE_DATE = "2000-01-02";

/** What a repeat schedule saves: the same fields as an expense, without a date and without the bill's own currency. */
export type ExpenseTemplate = Omit<ExpenseData, "spentOn" | "billNumber" | "originalCurrency" | "originalMinor">;

export function parseExpenseTemplate(raw: unknown): { ok: true; data: ExpenseTemplate } | { ok: false; fields: Record<string, string> } {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const r = parseExpense({ ...b, spentOn: TEMPLATE_DATE, billNumber: "", originalCurrency: "", originalAmount: "" });
  if (!r.ok) return r;
  const { spentOn: _d, billNumber: _b, originalCurrency: _c, originalMinor: _m, ...data } = r.data;
  void _d; void _b; void _c; void _m;
  return { ok: true, data };
}
