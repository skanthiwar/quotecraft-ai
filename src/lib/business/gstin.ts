const CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
// 2-digit state code, 10-char PAN, entity number, "Z", check character.
const SHAPE = /^(0[1-9]|[1-2][0-9]|3[0-9])[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** The official GSTIN checksum: base-36 weighted sum over the first 14 characters. */
export function gstinCheckChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const value = CHARS.indexOf(first14[i]);
    const product = value * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return CHARS[(36 - (sum % 36)) % 36];
}

/** True only for a well-formed GSTIN whose check character is correct. */
export function isValidGstin(input: string): boolean {
  const g = input.trim().toUpperCase();
  return SHAPE.test(g) && gstinCheckChar(g.slice(0, 14)) === g[14];
}
