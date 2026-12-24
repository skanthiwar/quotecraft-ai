import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  MoneyError,
  calculateQuote,
  divRoundHalfUp,
  formatMoney,
  parseMoney,
  shareDiscount,
  type Discount,
  type QuoteInput,
  type TaxConfig,
} from "./index";

const rupees = (r: number) => BigInt(r) * 100n;

describe("calculateQuote: the worked example from the mockups", () => {
  const input: QuoteInput = {
    lines: [
      { id: "a", quantity: "1", unitPrice: rupees(45_000) },
      { id: "b", quantity: "1", unitPrice: rupees(80_000) },
      { id: "c", quantity: "1", unitPrice: rupees(25_000) },
      { id: "d", quantity: "3", unitPrice: rupees(5_000) },
    ],
    discount: { kind: "percent", bps: 500 },
    tax: { kind: "gst_intra", rateBps: 1800 },
  };

  it("matches the figures shown in the design mockups", () => {
    const r = calculateQuote(input);
    expect(r.subtotal).toBe(rupees(165_000));
    expect(r.discount).toBe(rupees(8_250));
    expect(r.taxable).toBe(rupees(156_750));
    expect(r.taxLines.map((t) => [t.label, t.amount])).toEqual([
      ["CGST (9%)", 1_410_750n], // ₹14,107.50
      ["SGST (9%)", 1_410_750n],
    ]);
    expect(r.total).toBe(18_496_500n); // ₹1,84,965.00
  });

  it("formats in Indian digit grouping", () => {
    expect(formatMoney(18_496_500n, "INR")).toBe("₹1,84,965.00");
  });
});

describe("rounding", () => {
  it("rounds half up on line amounts (1.5 x ₹333.33 = ₹499.995 -> ₹500.00)", () => {
    const r = calculateQuote({
      lines: [{ id: "x", quantity: "1.5", unitPrice: 33_333n }],
      discount: { kind: "none" },
      tax: { kind: "none" },
    });
    expect(r.lines[0].amount).toBe(50_000n);
  });

  it("does not accumulate float error (0.1 + 0.2 style cases)", () => {
    const r = calculateQuote({
      lines: [
        { id: "1", quantity: "1", unitPrice: 10n },
        { id: "2", quantity: "1", unitPrice: 20n },
      ],
      discount: { kind: "none" },
      tax: { kind: "none" },
    });
    expect(r.total).toBe(30n);
  });

  it("gives the odd paisa to SGST so the halves add up exactly", () => {
    // ₹0.05 taxable at 18% = 0.9 paise -> rounds to 1 paisa total
    const r = calculateQuote({
      lines: [{ id: "x", quantity: "1", unitPrice: 5n }],
      discount: { kind: "none" },
      tax: { kind: "gst_intra", rateBps: 1800 },
    });
    expect(r.taxTotal).toBe(1n);
    expect(r.taxLines.map((t) => t.amount)).toEqual([0n, 1n]);
  });
});

describe("discounts and taxes", () => {
  const base = { lines: [{ id: "x", quantity: "1", unitPrice: rupees(1_000) }] };

  it("caps a fixed discount at the subtotal", () => {
    const r = calculateQuote({
      ...base,
      discount: { kind: "fixed", amount: rupees(5_000) },
      tax: { kind: "gst_inter", rateBps: 1800 },
    });
    expect(r.discount).toBe(rupees(1_000));
    expect(r.taxable).toBe(0n);
    expect(r.total).toBe(0n);
  });

  it("uses IGST as a single line for inter-state supply", () => {
    const r = calculateQuote({
      ...base,
      discount: { kind: "none" },
      tax: { kind: "gst_inter", rateBps: 1800 },
    });
    expect(r.taxLines).toHaveLength(1);
    expect(r.taxLines[0].label).toBe("IGST (18%)");
    expect(r.total).toBe(rupees(1_180));
  });

  it("supports quotes with no tax at all", () => {
    const r = calculateQuote({ ...base, discount: { kind: "none" }, tax: { kind: "none" } });
    expect(r.taxLines).toEqual([]);
    expect(r.total).toBe(rupees(1_000));
  });

  it("supports a generic single tax such as VAT", () => {
    const r = calculateQuote({
      ...base,
      discount: { kind: "none" },
      tax: { kind: "single", label: "VAT", rateBps: 2000 },
    });
    expect(r.taxLines[0].label).toBe("VAT (20%)");
    expect(r.total).toBe(rupees(1_200));
  });
});

describe("validation: bad input must throw, never produce a number", () => {
  const ok = { discount: { kind: "none" } as Discount, tax: { kind: "none" } as TaxConfig };

  it.each(["abc", "-1", "1,5", "1.2345", "", "1e3"])("rejects quantity %j", (q) => {
    expect(() =>
      calculateQuote({ lines: [{ id: "x", quantity: q, unitPrice: 100n }], ...ok }),
    ).toThrow(MoneyError);
  });

  it("rejects negative or absurd unit prices", () => {
    expect(() =>
      calculateQuote({ lines: [{ id: "x", quantity: "1", unitPrice: -1n }], ...ok }),
    ).toThrow(MoneyError);
    expect(() =>
      calculateQuote({ lines: [{ id: "x", quantity: "1", unitPrice: 10n ** 14n }], ...ok }),
    ).toThrow(MoneyError);
  });

  it("refuses a quote whose subtotal exceeds the safety cap", () => {
    const lines = Array.from({ length: 3 }, (_, i) => ({
      id: String(i),
      quantity: "1000",
      unitPrice: 5n * 10n ** 9n, // each line 5x10^12, together 1.5x10^13 > 10^13
    }));
    expect(() => calculateQuote({ lines, ...ok })).toThrow(MoneyError);
  });

  it("rejects tax or discount rates outside 0-100% and non-integers", () => {
    const lines = [{ id: "x", quantity: "1", unitPrice: 100n }];
    for (const bps of [-1, 10_001, 1.5, Number.NaN]) {
      expect(() =>
        calculateQuote({ lines, discount: { kind: "percent", bps }, tax: { kind: "none" } }),
      ).toThrow(MoneyError);
      expect(() =>
        calculateQuote({ lines, discount: { kind: "none" }, tax: { kind: "gst_inter", rateBps: bps } }),
      ).toThrow(MoneyError);
    }
  });
});

describe("parseMoney / formatMoney", () => {
  it("parses exactly, with no float involved", () => {
    expect(parseMoney("499.99", "INR")).toBe(49_999n);
    expect(parseMoney("0.1", "INR")).toBe(10n);
    expect(parseMoney("1500", "JPY")).toBe(1500n);
  });

  it("rejects too many decimals and junk", () => {
    expect(() => parseMoney("1.999", "INR")).toThrow(MoneyError);
    expect(() => parseMoney("₹100", "INR")).toThrow(MoneyError);
    expect(() => parseMoney("1.5", "JPY")).toThrow(MoneyError);
  });

  it("formats other currencies and zero-decimal currencies", () => {
    expect(formatMoney(123_456n, "USD", "en-US")).toBe("$1,234.56");
    expect(formatMoney(1500n, "JPY", "ja-JP")).toContain("1,500");
  });
});

describe("properties that must hold for ANY quote", () => {
  const lineArb = fc.record({
    id: fc.uuid(),
    quantity: fc
      .tuple(fc.integer({ min: 0, max: 10_000 }), fc.integer({ min: 0, max: 999 }))
      .map(([w, f]) => `${w}.${String(f).padStart(3, "0")}`),
    // Up to ₹1,00,000 per unit: keeps 30 lines far below the 10^13 safety cap.
    unitPrice: fc.bigInt({ min: 0n, max: 10_000_000n }),
  });
  const discountArb: fc.Arbitrary<Discount> = fc.oneof(
    fc.constant<Discount>({ kind: "none" }),
    fc.integer({ min: 0, max: 10_000 }).map((bps): Discount => ({ kind: "percent", bps })),
    fc.bigInt({ min: 0n, max: 1_000_000_000n }).map((amount): Discount => ({ kind: "fixed", amount })),
  );
  const taxArb: fc.Arbitrary<TaxConfig> = fc.oneof(
    fc.constant<TaxConfig>({ kind: "none" }),
    fc.integer({ min: 0, max: 10_000 }).map((rateBps): TaxConfig => ({ kind: "gst_intra", rateBps })),
    fc.integer({ min: 0, max: 10_000 }).map((rateBps): TaxConfig => ({ kind: "gst_inter", rateBps })),
  );
  const quoteArb = fc.record({
    lines: fc.array(lineArb, { maxLength: 30 }),
    discount: discountArb,
    tax: taxArb,
  });

  it("totals are internally consistent", () => {
    fc.assert(
      fc.property(quoteArb, (q) => {
        const r = calculateQuote(q);
        const lineSum = r.lines.reduce((s, l) => s + l.amount, 0n);
        const taxSum = r.taxLines.reduce((s, t) => s + t.amount, 0n);
        expect(r.subtotal).toBe(lineSum);
        expect(r.taxable).toBe(r.subtotal - r.discount);
        expect(r.taxTotal).toBe(taxSum);
        expect(r.total).toBe(r.taxable + r.taxTotal);
      }),
      { numRuns: 2000 },
    );
  });

  it("nothing is ever negative, and discount never exceeds subtotal", () => {
    fc.assert(
      fc.property(quoteArb, (q) => {
        const r = calculateQuote(q);
        for (const v of [r.subtotal, r.discount, r.taxable, r.taxTotal, r.total]) {
          expect(v >= 0n).toBe(true);
        }
        expect(r.discount <= r.subtotal).toBe(true);
      }),
      { numRuns: 2000 },
    );
  });

  it("is deterministic and independent of line order", () => {
    fc.assert(
      fc.property(quoteArb, (q) => {
        const a = calculateQuote(q);
        const b = calculateQuote({ ...q, lines: [...q.lines].reverse() });
        expect(b.total).toBe(a.total);
        expect(b.subtotal).toBe(a.subtotal);
      }),
      { numRuns: 1000 },
    );
  });
});

describe("per-line GST rates", () => {
  const line = (id: string, rupees: number, rateBps?: number) => ({ id, quantity: "1", unitPrice: BigInt(rupees * 100), rateBps });

  it("taxes each rate on its own lines and shows each rate separately (inside one state)", () => {
    const r = calculateQuote({
      lines: [line("a", 1000, 1800), line("b", 2000, 500)],
      discount: { kind: "none" },
      tax: { kind: "gst_intra", rateBps: 1800 },
    });
    expect(r.taxLines.map((t) => [t.label, t.amount])).toEqual([
      ["CGST (2.5%)", 5_000n], // 5% of 2,000.00 = 100.00, half each
      ["SGST (2.5%)", 5_000n],
      ["CGST (9%)", 9_000n], // 18% of 1,000.00 = 180.00, half each
      ["SGST (9%)", 9_000n],
    ]);
    expect(r.taxTotal).toBe(10_000n + 18_000n);
    expect(r.total).toBe(300_000n + 28_000n);
  });

  it("uses IGST for each rate across states", () => {
    const r = calculateQuote({
      lines: [line("a", 1000, 0), line("b", 1000)],
      discount: { kind: "none" },
      tax: { kind: "gst_inter", rateBps: 1800 },
    });
    // The 0% (exempt) line still shows, at nil tax, so the invoice is transparent.
    expect(r.taxLines.map((t) => [t.label, t.amount])).toEqual([["IGST (0%)", 0n], ["IGST (18%)", 18_000n]]);
    expect(r.taxTotal).toBe(18_000n);
  });

  it("shares a percentage discount across rates, so each rate is taxed after its share", () => {
    const r = calculateQuote({
      lines: [line("a", 1000, 1800), line("b", 1000, 500)],
      discount: { kind: "percent", bps: 1000 }, // 10% of 2000 = 200 -> 100 each
      tax: { kind: "gst_inter", rateBps: 1800 },
    });
    expect(r.discount).toBe(20_000n);
    expect(r.taxLines.map((t) => [t.label, t.amount])).toEqual([
      ["IGST (5%)", 4_500n], // 5% of 900
      ["IGST (18%)", 16_200n], // 18% of 900
    ]);
    expect(r.total).toBe(180_000n + 20_700n);
  });

  it("shares a fixed discount to the exact paisa", () => {
    expect(shareDiscount([100n, 100n, 100n], 100n)).toEqual([34n, 33n, 33n]);
    expect(shareDiscount([300n, 100n], 1n)).toEqual([1n, 0n]);
    expect(shareDiscount([0n, 0n], 50n)).toEqual([0n, 0n]);
    expect(shareDiscount([500n, 250n], 0n)).toEqual([0n, 0n]);
  });

  it("with no per-line rates gives exactly the old single-rate answer", () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ q: fc.integer({ min: 0, max: 5000 }), p: fc.integer({ min: 0, max: 5_000_000 }) }), { minLength: 1, maxLength: 8 }),
        fc.integer({ min: 0, max: 2800 }),
        fc.integer({ min: 0, max: 5000 }),
        (rows, rate, discBps) => {
          const lines = rows.map((x, i) => ({ id: String(i), quantity: (x.q / 1000).toFixed(3), unitPrice: BigInt(x.p) }));
          const r = calculateQuote({ lines, discount: { kind: "percent", bps: discBps }, tax: { kind: "gst_intra", rateBps: rate * 2 } });
          const expected = divRoundHalfUp(r.taxable * BigInt(rate * 2), 10_000n);
          expect(r.taxTotal).toBe(expected);
          expect(r.taxLines).toHaveLength(2);
        },
      ),
    );
  });

  it("always adds up: total = taxable + tax, and every rate's tax is its taxable x its rate", () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ p: fc.integer({ min: 0, max: 2_000_000 }), rate: fc.constantFrom(undefined, 0, 500, 1800, 4000) }), { minLength: 1, maxLength: 10 }),
        fc.integer({ min: 0, max: 5_000_000 }),
        (rows, fixed) => {
          const lines = rows.map((x, i) => ({ id: String(i), quantity: "1", unitPrice: BigInt(x.p), rateBps: x.rate }));
          const r = calculateQuote({ lines, discount: { kind: "fixed", amount: BigInt(fixed) }, tax: { kind: "gst_inter", rateBps: 1800 } });
          expect(r.total).toBe(r.taxable + r.taxTotal);
          expect(r.taxable).toBe(r.subtotal - r.discount);
          // Recompute the per-rate taxable from the shares and compare with what was charged.
          const shares = shareDiscount(r.lines.map((l) => l.amount), r.discount);
          expect(shares.reduce((a, b) => a + b, 0n)).toBe(r.discount);
          const byRate = new Map<number, bigint>();
          lines.forEach((l, i) => byRate.set(l.rateBps ?? 1800, (byRate.get(l.rateBps ?? 1800) ?? 0n) + r.lines[i].amount - shares[i]));
          for (const t of r.taxLines) expect(t.amount).toBe(divRoundHalfUp((byRate.get(t.rateBps) ?? 0n) * BigInt(t.rateBps), 10_000n));
        },
      ),
    );
  });

  it("refuses a line rate when GST is off, or out of range", () => {
    const base = { lines: [line("a", 100, 500)], discount: { kind: "none" } as const };
    expect(() => calculateQuote({ ...base, tax: { kind: "none" } })).toThrow(MoneyError);
    expect(() => calculateQuote({ ...base, tax: { kind: "single", label: "VAT", rateBps: 500 } })).toThrow(MoneyError);
    expect(() => calculateQuote({ lines: [line("a", 100, 10_001)], discount: { kind: "none" }, tax: { kind: "gst_inter", rateBps: 500 } })).toThrow(MoneyError);
  });
});

describe("toPlainDecimal", () => {
  it("writes minor units as an editable decimal", async () => {
    const { toPlainDecimal } = await import("./index");
    expect(toPlainDecimal(1_180_050n, "INR")).toBe("11800.50");
    expect(toPlainDecimal(5n, "INR")).toBe("0.05");
    expect(toPlainDecimal(0n, "INR")).toBe("0.00");
    expect(toPlainDecimal(-5n, "INR")).toBe("0.00");
  });
});
