/**
 * Money primitives.
 *
 * RULES (see docs/decision-log.md, D7):
 *  - Money is a `bigint` count of MINOR units (paise for INR, cents for USD).
 *    1 rupee = 100n. There are no floating-point numbers anywhere in the maths.
 *  - Rounding is always "half up" (0.5 rounds away from zero) on non-negative values.
 *  - Nothing in this file is ever computed by AI.
 */

import { localeForCurrency } from "./currencies";

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MoneyError";
  }
}

/** Largest amount we accept per figure: 10^13 minor units (₹100 billion). */
export const MAX_MINOR = 10n ** 13n;

/** Number of minor-unit digits for a currency (INR=2, JPY=0), from the platform's own data. */
export function minorDigits(currency: string): number {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions()
      .maximumFractionDigits ?? 2;
  } catch {
    throw new MoneyError(`Unknown currency code: ${currency}`);
  }
}

/** Integer division n / d rounded half-up. Requires n >= 0 and d > 0. */
export function divRoundHalfUp(n: bigint, d: bigint): bigint {
  if (n < 0n || d <= 0n) throw new MoneyError("divRoundHalfUp needs n >= 0 and d > 0");
  return (2n * n + d) / (2n * d);
}

/**
 * Parse a plain decimal string ("1500", "1500.5") into a scaled integer.
 * Strict on purpose: no commas, no signs, no currency symbols. The UI must
 * clean user input first, because "1,5" means different things in different locales.
 */
export function parseScaled(input: string, scale: number, what = "value"): bigint {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(input.trim());
  if (!m) throw new MoneyError(`Invalid ${what}: "${input}"`);
  const frac = m[2] ?? "";
  if (frac.length > scale) {
    throw new MoneyError(`${what} allows at most ${scale} decimal places: "${input}"`);
  }
  return BigInt(m[1] + frac.padEnd(scale, "0"));
}

/** Parse an amount like "45000" or "499.99" into minor units for the currency. */
export function parseMoney(input: string, currency: string): bigint {
  const minor = parseScaled(input, minorDigits(currency), "amount");
  if (minor > MAX_MINOR) throw new MoneyError("Amount is too large");
  return minor;
}

/**
 * Format minor units for display, e.g. formatMoney(18496500n, "INR") -> "₹1,84,965.00".
 * Display only: never parse this output back into a number.
 */
export function formatMoney(minor: bigint, currency: string, locale = localeForCurrency(currency)): string {
  const digits = minorDigits(currency);
  const negative = minor < 0n;
  const abs = negative ? -minor : minor;
  const s = abs.toString().padStart(digits + 1, "0");
  const decimal =
    digits === 0 ? s : `${s.slice(0, s.length - digits)}.${s.slice(s.length - digits)}`;
  // Intl accepts exact decimal strings, so no float conversion happens here.
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(
    `${negative ? "-" : ""}${decimal}` as Intl.StringNumericLiteral,
  );
}

/** Minor units as a plain decimal string for an input box: 1180050n INR -> "11800.50". Never negative. */
export function toPlainDecimal(minor: bigint, currency: string): string {
  const digits = minorDigits(currency);
  const abs = minor < 0n ? 0n : minor;
  const s = abs.toString().padStart(digits + 1, "0");
  return digits === 0 ? s : `${s.slice(0, s.length - digits)}.${s.slice(s.length - digits)}`;
}
