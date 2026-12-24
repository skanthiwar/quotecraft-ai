import { MAX_MINOR, MoneyError, divRoundHalfUp, parseScaled } from "./money";

/**
 * Quotation calculation engine. The ONLY place totals are computed.
 * The server runs this before saving and before generating a PDF; the
 * browser may run it for instant preview, but its answer is never trusted.
 *
 * Order of operations (matches Indian invoicing practice):
 *   line amount = quantity x unit price            (each rounded half-up)
 *   subtotal    = sum of line amounts
 *   discount    = percent of subtotal, or a fixed amount (never more than subtotal)
 *   taxable     = subtotal - discount
 *   tax         = taxable x rate                    (rounded half-up, once per rate)
 *   total       = taxable + tax
 *
 * Lines may carry their own GST rate (GST taxes goods and services at different rates). Then the
 * discount is shared across the lines in proportion to their amounts (to the exact paisa), each rate's
 * taxable value is taxed once, and every rate gets its own tax lines. With no per-line rates this is
 * exactly the single-rate calculation above.
 */

export type Discount =
  | { kind: "none" }
  | { kind: "percent"; bps: number } // basis points: 500 = 5%
  | { kind: "fixed"; amount: bigint }; // minor units

export type TaxConfig =
  | { kind: "none" }
  /** GST within one state: shown as CGST + SGST halves. rateBps is the TOTAL rate (1800 = 18%). */
  | { kind: "gst_intra"; rateBps: number }
  /** GST across states: shown as IGST. */
  | { kind: "gst_inter"; rateBps: number }
  /** Any other single tax (VAT, sales tax...). */
  | { kind: "single"; label: string; rateBps: number };

export interface LineItemInput {
  id: string;
  /** Decimal string with up to 3 places, e.g. "1", "2.5". */
  quantity: string;
  /** Minor units per single unit. */
  unitPrice: bigint;
  /** This line's own GST rate in basis points. Omitted: the document's rate. Only valid with GST. */
  rateBps?: number;
}

export interface QuoteInput {
  lines: LineItemInput[];
  discount: Discount;
  tax: TaxConfig;
}

export interface TaxLine {
  label: string;
  rateBps: number;
  amount: bigint;
}

export interface QuoteResult {
  lines: { id: string; amount: bigint }[];
  subtotal: bigint;
  discount: bigint;
  taxable: bigint;
  taxLines: TaxLine[];
  taxTotal: bigint;
  total: bigint;
}

const MAX_LINES = 500;
const QTY_SCALE = 3;
const QTY_ONE = 10n ** BigInt(QTY_SCALE);

function assertBps(bps: number, what: string) {
  if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) {
    throw new MoneyError(`${what} must be a whole number of basis points between 0 and 10000`);
  }
}

function assertMinor(v: bigint, what: string) {
  if (v < 0n || v > MAX_MINOR) throw new MoneyError(`${what} is out of range`);
}

/** 1800 -> "18", 250 -> "2.5", 1850 -> "18.5" */
export function percentLabel(bps: number): string {
  return (bps / 100).toFixed(2).replace(/\.?0+$/, "");
}

/**
 * Splits a discount across lines in proportion to their amounts. Always adds up to exactly the discount:
 * whole paise first, then the leftover paise go to the largest remainders (earlier line wins a tie).
 */
export function shareDiscount(amounts: bigint[], discount: bigint): bigint[] {
  const total = amounts.reduce((a, b) => a + b, 0n);
  if (discount === 0n || total === 0n) return amounts.map(() => 0n);
  const base = amounts.map((a) => (discount * a) / total);
  const rem = amounts.map((a) => (discount * a) % total);
  let left = discount - base.reduce((a, b) => a + b, 0n);
  const order = amounts.map((_, i) => i).sort((i, j) => (rem[j] > rem[i] ? 1 : rem[j] < rem[i] ? -1 : i - j));
  for (const i of order) {
    if (left === 0n) break;
    base[i] += 1n;
    left -= 1n;
  }
  return base;
}

export function calculateQuote(input: QuoteInput): QuoteResult {
  if (input.lines.length > MAX_LINES) throw new MoneyError(`At most ${MAX_LINES} line items`);

  // 1. Line amounts
  const lines = input.lines.map((line) => {
    assertMinor(line.unitPrice, "Unit price");
    const qty = parseScaled(line.quantity, QTY_SCALE, "quantity");
    const amount = divRoundHalfUp(qty * line.unitPrice, QTY_ONE);
    assertMinor(amount, "Line amount");
    return { id: line.id, amount };
  });
  const subtotal = lines.reduce((sum, l) => sum + l.amount, 0n);
  assertMinor(subtotal, "Subtotal");

  // 2. Discount (capped so taxable never goes negative)
  let discount = 0n;
  const d = input.discount;
  if (d.kind === "percent") {
    assertBps(d.bps, "Discount");
    discount = divRoundHalfUp(subtotal * BigInt(d.bps), 10_000n);
  } else if (d.kind === "fixed") {
    assertMinor(d.amount, "Discount");
    discount = d.amount > subtotal ? subtotal : d.amount;
  }
  const taxable = subtotal - discount;

  // 3. Tax: once per distinct rate on that rate's taxable value, then split for display
  const taxLines: TaxLine[] = [];
  const t = input.tax;
  const hasOwnRates = input.lines.some((l) => l.rateBps !== undefined);
  if (hasOwnRates && t.kind !== "gst_intra" && t.kind !== "gst_inter") {
    throw new MoneyError("A rate on a single line needs GST to be switched on");
  }
  if (t.kind !== "none") {
    assertBps(t.rateBps, "Tax rate");
    // Taxable value per line: its amount less its share of the discount.
    const shares = shareDiscount(lines.map((l) => l.amount), discount);
    const groups = new Map<number, bigint>();
    input.lines.forEach((line, i) => {
      const rate = line.rateBps ?? t.rateBps;
      if (line.rateBps !== undefined) assertBps(rate, "Line tax rate");
      groups.set(rate, (groups.get(rate) ?? 0n) + lines[i].amount - shares[i]);
    });
    let rates = [...groups.keys()].filter((r) => groups.get(r)! > 0n).sort((x, y) => x - y);
    if (rates.length === 0) rates = [t.rateBps]; // nothing taxable yet: still show the document rate
    for (const rate of rates) {
      const tax = divRoundHalfUp((groups.get(rate) ?? 0n) * BigInt(rate), 10_000n);
      if (t.kind === "gst_intra") {
        // Halves always add back to the exact tax (SGST takes any odd paisa).
        const cgst = tax / 2n;
        const half = rate / 2;
        taxLines.push({ label: `CGST (${percentLabel(half)}%)`, rateBps: half, amount: cgst });
        taxLines.push({ label: `SGST (${percentLabel(rate - half)}%)`, rateBps: rate - half, amount: tax - cgst });
      } else if (t.kind === "gst_inter") {
        taxLines.push({ label: `IGST (${percentLabel(rate)}%)`, rateBps: rate, amount: tax });
      } else {
        taxLines.push({ label: `${t.label} (${percentLabel(rate)}%)`, rateBps: rate, amount: tax });
      }
    }
  }
  const taxTotal = taxLines.reduce((sum, l) => sum + l.amount, 0n);

  return { lines, subtotal, discount, taxable, taxLines, taxTotal, total: taxable + taxTotal };
}
