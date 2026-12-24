import { describe, expect, it } from "vitest";
import { computeQuoteForm, type QuoteForm } from "./compute-form";

const form: QuoteForm = {
  currency: "INR",
  lines: [
    { id: "a", description: "UI/UX design", quantity: "1", unitPrice: "45000" },
    { id: "b", description: "Frontend", quantity: "1", unitPrice: "80000" },
    { id: "c", description: "CMS", quantity: "1", unitPrice: "25000" },
    { id: "d", description: "Maintenance", quantity: "3", unitPrice: "5000" },
  ],
  discountKind: "percent",
  discountValue: "5",
  taxKind: "gst_intra",
  gstRatePercent: "18",
};

describe("computeQuoteForm", () => {
  it("turns typed text into the same totals as the mockup", () => {
    const r = computeQuoteForm(form);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.result.total).toBe(18_496_500n);
  });

  it("treats blank fields as zero while the user is typing", () => {
    const r = computeQuoteForm({
      ...form,
      lines: [{ id: "a", description: "", quantity: "", unitPrice: "" }],
    });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.result.total).toBe(0n);
  });

  it("reports which field is wrong instead of guessing", () => {
    const r = computeQuoteForm({
      ...form,
      lines: [{ id: "a", description: "", quantity: "2", unitPrice: "12,000" }],
      discountValue: "abc",
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.lines.a.unitPrice).toBeDefined();
      expect(r.errors.lines.a.quantity).toBeUndefined();
      expect(r.errors.discount).toBeDefined();
    }
  });

  it("parses a 12.5% discount as 1250 basis points", () => {
    const r = computeQuoteForm({ ...form, discountValue: "12.5" });
    expect(r.ok && r.result.discount).toBe(2_062_500n); // 12.5% of ₹1,65,000
  });

  it("uses a line's own GST rate, and its total matches the engine", () => {
    const r = computeQuoteForm({
      ...form,
      discountKind: "none",
      lines: [
        { id: "a", description: "Service", quantity: "1", unitPrice: "1000", hsn: "998314" },
        { id: "b", description: "Goods", quantity: "1", unitPrice: "1000", hsn: "4901", taxRate: "5" },
      ],
    });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.result.total).toBe(200_000n + 18_000n + 5_000n);
  });

  it("explains a bad HSN code or line rate in plain words", () => {
    const bad = (extra: object) =>
      computeQuoteForm({ ...form, lines: [{ id: "a", description: "x", quantity: "1", unitPrice: "100", ...extra }] });
    const h = bad({ hsn: "12" });
    expect(!h.ok && h.errors.lines.a.hsn).toMatch(/4, 6 or 8 digits/);
    const t = bad({ taxRate: "250" });
    expect(!t.ok && t.errors.lines.a.taxRate).toMatch(/between 0 and 100/);
    const w = bad({ taxRate: "five" });
    expect(!w.ok && w.errors.lines.a.taxRate).toMatch(/numbers only/);
  });

  it("ignores a line rate when no tax is charged", () => {
    const r = computeQuoteForm({ ...form, taxKind: "none", discountKind: "none", lines: [{ id: "a", description: "x", quantity: "1", unitPrice: "100", taxRate: "5" }] });
    expect(r.ok && r.result.total).toBe(10_000n);
  });
});
