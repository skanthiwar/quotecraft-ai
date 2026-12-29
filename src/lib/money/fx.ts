import { MoneyError, divRoundHalfUp, minorDigits, parseScaled } from "./money";

/** Rates have at most four decimal places, e.g. "83.2500". */
const RATE_DECIMALS = 4;
/** A rate above this (1,00,000 rupees per unit) is certainly a typing slip. */
const MAX_RATE_SCALED = 100_000n * 10n ** BigInt(RATE_DECIMALS);

/** The rate the owner typed ("1 USD = ₹83.25"), as a whole number of 1/10,000ths. Throws MoneyError with plain advice. */
export function parseRate(input: string): bigint {
  let scaled: bigint;
  try {
    scaled = parseScaled(input.trim(), RATE_DECIMALS, "rate");
  } catch (e) {
    if (e instanceof MoneyError) {
      const places = /at most (\d+) decimal places/.exec(e.message);
      if (places) throw new MoneyError(`Use at most ${places[1]} decimal places for the rate.`);
      throw new MoneyError("Enter the rate as a plain number, like 83.25.");
    }
    throw e;
  }
  if (scaled <= 0n) throw new MoneyError("The rate must be more than zero.");
  if (scaled > MAX_RATE_SCALED) throw new MoneyError("That rate is too large. Enter rupees for one unit of the document's currency.");
  return scaled;
}

/**
 * The rupee value of an amount in another currency at the rate the owner entered, in whole paise, rounded half up once.
 * Whole numbers only: paise = minor / 10^digits * rate / 10^4 * 100.
 */
export function toInrMinor(minor: bigint, currency: string, rateScaled: bigint): bigint {
  if (minor < 0n) throw new MoneyError("toInrMinor needs a non-negative amount");
  const digits = BigInt(minorDigits(currency));
  return divRoundHalfUp(minor * rateScaled * 100n, 10n ** digits * 10n ** BigInt(RATE_DECIMALS));
}

/** "83.25" for a stored rate, always without trailing noise (83.2500 -> "83.25", 80 -> "80"). */
export function rateLabel(rateScaled: bigint): string {
  const s = rateScaled.toString().padStart(RATE_DECIMALS + 1, "0");
  const whole = s.slice(0, s.length - RATE_DECIMALS);
  const frac = s.slice(s.length - RATE_DECIMALS).replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole;
}
