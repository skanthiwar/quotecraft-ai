import { formatIsoDate } from "@/lib/dates";
import { formatMoney, rateLabel } from "@/lib/money";
import { inrValue, type QuoteForm } from "./compute-form";

/**
 * The two optional lines a foreign-currency document prints under its totals. Both come from what the owner typed
 * and from server-side arithmetic; neither is an official rate or legal advice, and the wording says so.
 */
export function foreignLines(form: QuoteForm, total: bigint): { taxNote?: string; inrLine?: string } {
  const out: { taxNote?: string; inrLine?: string } = {};
  const note = (form.taxNote ?? "").trim();
  if (note) out.taxNote = note;
  const v = inrValue(form, total);
  if (v) {
    out.inrLine = `Value in rupees: ${formatMoney(v.inr, "INR")}, at the supplier's rate of ₹${rateLabel(v.rate)} per ${form.currency}${v.date ? ` as on ${formatIsoDate(v.date)}` : ""}.`;
  }
  return out;
}
