import { z } from "zod";
import { isCurrencyCode } from "@/lib/money/currencies";

/** What a new document starts from. Every part is optional; nothing set means the built-in starting values. */
export interface DocumentDefaults {
  /** Invoice due date: 0 = leave it empty, 1 to 365 = that many days after the issue date, null = the built-in 15. */
  dueDays: number | null;
  currency: string | null;
  taxKind: "none" | "gst_intra" | "gst_inter" | null;
  gstRatePercent: string | null;
}

export const NO_DEFAULTS: DocumentDefaults = { dueDays: null, currency: null, taxKind: null, gstRatePercent: null };
export const BUILT_IN_DUE_DAYS = 15;
export const GST_RATE_CHOICES = ["0", "5", "12", "18", "28"] as const;

const blank = (v: unknown) => (typeof v === "string" && v.trim() === "") || v === null || v === undefined;

/** The settings form sends text; blank means "no default". Whatever cannot be used is refused with a message. */
export const defaultsSchema = z.object({
  dueDays: z
    .union([z.string(), z.number(), z.null()])
    .transform((v, ctx) => {
      if (blank(v)) return null;
      const n = Number(String(v).trim());
      if (!Number.isInteger(n) || n < 0 || n > 365) {
        ctx.addIssue({ code: "custom", message: "Enter a whole number of days from 0 to 365." });
        return z.NEVER;
      }
      return n;
    }),
  currency: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .refine((v) => v === null || isCurrencyCode(v), "Choose a currency from the list."),
  taxKind: z.enum(["", "none", "gst_intra", "gst_inter"]).transform((v) => (v === "" ? null : v)),
  gstRatePercent: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .refine((v) => v === null || (GST_RATE_CHOICES as readonly string[]).includes(v), "Choose a GST rate from the list."),
});
export type DefaultsInput = z.input<typeof defaultsSchema>;

/** The invoice due date a new invoice starts with ("" = none), from today's date in India. */
export function startingDueDate(today: string, d: DocumentDefaults, addDays: (iso: string, n: number) => string): string {
  const days = d.dueDays ?? BUILT_IN_DUE_DAYS;
  return days === 0 ? "" : addDays(today, days);
}

/** The pieces of a new document's form the defaults change. Only what is set is returned, so the rest stays as built in. */
export function startingForm(d: DocumentDefaults): { currency?: string; taxKind?: DocumentDefaults["taxKind"] & string; gstRatePercent?: string } {
  const out: { currency?: string; taxKind?: "none" | "gst_intra" | "gst_inter"; gstRatePercent?: string } = {};
  if (d.currency) out.currency = d.currency;
  // GST is switched off for a foreign currency unless a tax type was chosen on purpose, as the form already does by hand.
  if (d.taxKind) out.taxKind = d.taxKind;
  else if (d.currency && d.currency !== "INR") out.taxKind = "none";
  if (d.gstRatePercent) out.gstRatePercent = d.gstRatePercent;
  return out;
}
