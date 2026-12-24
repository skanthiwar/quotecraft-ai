const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

/** 1..99 */
function underHundred(n: number): string {
  if (n < 20) return ONES[n];
  return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : "");
}

/** 1..999 */
function underThousand(n: number): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  return [h ? `${ONES[h]} Hundred` : "", rest ? underHundred(rest) : ""].filter(Boolean).join(" ");
}

/**
 * A whole number in the Indian system (thousand, lakh, crore): 1,47,500 -> "One Lakh Forty-Seven Thousand Five Hundred".
 * Crores keep counting upward ("One Hundred Crore") rather than inventing larger names.
 */
export function wholeInWords(n: bigint): string {
  if (n === 0n) return "Zero";
  if (n < 0n) throw new RangeError("Amounts in words cannot be negative");
  const parts: string[] = [];
  const crore = n / 10_000_000n;
  if (crore > 0n) parts.push(`${wholeInWords(crore)} Crore`);
  const lakh = Number((n % 10_000_000n) / 100_000n);
  if (lakh) parts.push(`${underHundred(lakh)} Lakh`);
  const thousand = Number((n % 100_000n) / 1_000n);
  if (thousand) parts.push(`${underHundred(thousand)} Thousand`);
  const rest = Number(n % 1_000n);
  if (rest) parts.push(underThousand(rest));
  return parts.join(" ");
}

/**
 * An amount in rupees and paise, as printed on Indian invoices:
 * 14750000 paise -> "Rupees One Lakh Forty-Seven Thousand Five Hundred Only"
 * 12050 paise    -> "Rupees One Hundred Twenty and Paise Fifty Only"
 */
export function rupeesInWords(minor: bigint): string {
  const rupees = minor / 100n;
  const paise = Number(minor % 100n);
  const main = `Rupees ${wholeInWords(rupees)}`;
  return paise ? `${main} and Paise ${underHundred(paise)} Only` : `${main} Only`;
}
