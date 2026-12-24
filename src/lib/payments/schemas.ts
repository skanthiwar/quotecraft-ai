import { z } from "zod";
import { paymentMethods } from "@/db/schema/payments";
import { isValidIsoDate, todayIst } from "@/lib/dates";
import { MoneyError, parseMoney } from "@/lib/money";

export const paymentMethodLabels: Record<(typeof paymentMethods)[number], string> = {
  bank_transfer: "Bank transfer",
  upi: "UPI",
  cash: "Cash",
  cheque: "Cheque",
  card: "Card",
  other: "Other",
};

export const paymentBodySchema = z.object({
  amount: z.string().max(20),
  paidOn: z.string().refine(isValidIsoDate, "Enter a valid date"),
  method: z.enum(paymentMethods),
  note: z.string().max(200).default(""),
});

/** Turns the typed amount into paise, or says what is wrong in plain words. */
export function parsePaymentAmount(raw: string, currency: string): { ok: true; minor: bigint } | { ok: false; error: string } {
  try {
    const minor = parseMoney(raw.trim(), currency);
    if (minor <= 0n) return { ok: false, error: "Enter an amount greater than zero." };
    return { ok: true, minor };
  } catch (e) {
    return { ok: false, error: e instanceof MoneyError ? "Use numbers only, with no commas or symbols. For example 5000 or 5000.50." : "Enter a valid amount." };
  }
}

/** A payment cannot be dated in the future: it records money already received. */
export const isFuture = (isoDate: string) => isoDate > todayIst();
