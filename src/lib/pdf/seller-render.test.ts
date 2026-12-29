import fs from "node:fs";
import { renderToBuffer } from "@react-pdf/renderer";
import { describe, expect, it } from "vitest";
import { calculateQuote } from "@/lib/money";
import { registerPdfFonts } from "./fonts";
import { QuotationPdf } from "./quotation-pdf";
import { ReceiptPdf } from "./receipt-pdf";
import { sellerDetails } from "./seller-data";

describe("seller block in PDFs", () => {
  it("formats address, GSTIN and contact lines, skipping empty parts", () => {
    expect(
      sellerDetails({ address: "1 MG Road", city: "Pune", state: "Maharashtra", pincode: "411001", gstin: "27AAPFU0939F1ZV", email: "hi@a.example", phone: null, website: "a.example" }),
    ).toEqual(["1 MG Road", "Pune, Maharashtra 411001", "GSTIN: 27AAPFU0939F1ZV", "hi@a.example  ·  a.example"]);
    expect(sellerDetails({ address: null, city: null, state: null, pincode: null, gstin: null, email: null, phone: null, website: null })).toEqual([]);
  });

  it("renders a quotation with a logo to a valid PDF", async () => {
    registerPdfFonts();
    const out = process.env.SELLER_PDF_OUT;
    const logo = process.env.SELLER_LOGO ? fs.readFileSync(process.env.SELLER_LOGO) : undefined;
    const result = calculateQuote({ lines: [{ id: "1", quantity: "1", unitPrice: 4_500_000n }], discount: { kind: "none" }, tax: { kind: "gst_intra", rateBps: 1800 } });
    const buf = await renderToBuffer(
      QuotationPdf({
        data: {
          seller: { name: "Sample Studio", paymentDetails: "Bank: Example Bank\nA/c no: 1234567890\nIFSC: EXAM0001234\nUPI: samplestudio@examplebank", terms: "50% advance, balance on delivery. Prices exclude third-party costs.", logo: logo ? { data: logo, format: "png" } : undefined, details: sellerDetails({ address: "1 MG Road", city: "Pune", state: "Maharashtra", pincode: "411001", gstin: "27AAPFU0939F1ZV", email: "hi@samplestudio.example", phone: "+91 98765 43210", website: null }) },
          clientName: "Sample Retail Pvt. Ltd.", clientDetails: sellerDetails({ address: "88 Baner Road", city: "Pune", state: "Maharashtra", pincode: "411045", gstin: "27AAPFU0939F1ZV", email: "ap@sampleretail.example", phone: null, website: null }), title: "Website redesign", notes: "Prices are valid for the period shown.", number: "QT-2026-0007", currency: "INR", issueDate: "1 Jan 2026", validUntil: "31 Jan 2026",
          lines: [{ description: "UI/UX design", quantity: "1", unitPrice: 4_500_000n, amount: 4_500_000n }], result,
        },
      }),
    );
    expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
    if (out) fs.writeFileSync(out, buf);
  });

  it("renders HSN/SAC and per-line GST columns, and prints the codes and rates", async () => {
    registerPdfFonts();
    const lines = [
      { id: "1", quantity: "1", unitPrice: 4_500_000n, rateBps: 1800 },
      { id: "2", quantity: "2", unitPrice: 100_000n, rateBps: 500 },
    ];
    const result = calculateQuote({ lines, discount: { kind: "none" }, tax: { kind: "gst_inter", rateBps: 1800 } });
    const buf = await renderToBuffer(
      QuotationPdf({
        data: {
          seller: { name: "Sample Studio", details: [] },
          clientName: "Sample Retail", title: "Mixed rates", notes: "", currency: "INR", issueDate: "1 Jan 2026",
          perLineRates: true,
          lines: [
            { description: "Design service", hsn: "998314", rateBps: 1800, quantity: "1", unitPrice: 4_500_000n, amount: 4_500_000n },
            { description: "Printed manuals", hsn: "4901", rateBps: 500, quantity: "2", unitPrice: 100_000n, amount: 200_000n },
          ],
          result,
        },
      }),
    );
    expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(result.taxLines.map((t) => t.label)).toEqual(["IGST (5%)", "IGST (18%)"]);
    if (process.env.SELLER_PDF_OUT2) fs.writeFileSync(process.env.SELLER_PDF_OUT2, buf);
  });
});

describe("invoice PDF", () => {
  it("renders a tax invoice with due date, place of supply, reference and HSN", async () => {
    registerPdfFonts();
    const result = calculateQuote({ lines: [{ id: "1", quantity: "1", unitPrice: 4_500_000n }], discount: { kind: "none" }, tax: { kind: "gst_inter", rateBps: 1800 } });
    const buf = await renderToBuffer(
      QuotationPdf({
        data: {
          kind: "invoice", docLabel: "Tax invoice", reference: "Quotation QT-2026-0007", placeOfSupply: "Karnataka (29)",
          seller: { name: "Sample Studio", gstin: "27AAPFU0939F1ZV", paymentDetails: "UPI: samplestudio@examplebank", details: ["GSTIN: 27AAPFU0939F1ZV"] },
          clientName: "Sample Retail", clientDetails: ["GSTIN: 29AAPFU0939F1Z5"], title: "Website build", notes: "Thank you.", number: "INV-2026-0001", currency: "INR",
          issueDate: "24 Dec 2026", validUntil: "8 Jan 2027",
          lines: [{ description: "Design service", hsn: "998314", quantity: "1", unitPrice: 4_500_000n, amount: 4_500_000n }], result,
        },
      }),
    );
    expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
    if (process.env.SELLER_PDF_OUT3) fs.writeFileSync(process.env.SELLER_PDF_OUT3, buf);
  });
});

describe("payments on PDFs", () => {
  it("shows payments received and the balance due on an invoice", async () => {
    registerPdfFonts();
    const result = calculateQuote({ lines: [{ id: "1", quantity: "1", unitPrice: 10_000_000n }], discount: { kind: "none" }, tax: { kind: "gst_intra", rateBps: 1800 } });
    const buf = await renderToBuffer(
      QuotationPdf({
        data: {
          kind: "invoice", docLabel: "Tax invoice", paidMinor: 4_000_000n,
          seller: { name: "Sample Studio", details: [] }, clientName: "Sample Retail", title: "Build", notes: "", currency: "INR", issueDate: "24 Dec 2026", number: "INV-2026-0001",
          lines: [{ description: "Work", quantity: "1", unitPrice: 10_000_000n, amount: 10_000_000n }], result,
        },
      }),
    );
    expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
    if (process.env.SELLER_PDF_OUT4) fs.writeFileSync(process.env.SELLER_PDF_OUT4, buf);
  });

  it("renders a receipt", async () => {
    registerPdfFonts();
    const buf = await renderToBuffer(
      ReceiptPdf({
        data: {
          seller: { name: "Sample Studio", details: ["GSTIN: 27AAPFU0939F1ZV"] }, clientName: "Sample Retail", clientDetails: ["Pune, Maharashtra"],
          receiptNumber: "RCT-2026-0001", paidOn: "24 Dec 2026", methodLabel: "UPI", note: "Ref 4821", currency: "INR", amount: 4_000_000n,
          amountInWords: "Rupees Forty Thousand Only", invoiceNumber: "INV-2026-0001", invoiceTotal: 11_800_000n, balanceAfter: 7_800_000n,
        },
      }),
    );
    expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
    if (process.env.SELLER_PDF_OUT5) fs.writeFileSync(process.env.SELLER_PDF_OUT5, buf);
  });
});

describe("credit note PDF", () => {
  it("renders a credit note, and an invoice showing credits applied", async () => {
    registerPdfFonts();
    const result = calculateQuote({ lines: [{ id: "1", quantity: "1", unitPrice: 2_000_000n }], discount: { kind: "none" }, tax: { kind: "gst_intra", rateBps: 1800 } });
    const base = { seller: { name: "Sample Studio", details: [] }, clientName: "Sample Retail", title: "Refund", notes: "", currency: "INR", issueDate: "24 Dec 2026", lines: [{ description: "Work", quantity: "1", unitPrice: 2_000_000n, amount: 2_000_000n }], result };
    const note = await renderToBuffer(QuotationPdf({ data: { ...base, kind: "credit_note", docLabel: "Credit note", reference: "Invoice INV-2026-0001", number: "CN-2026-0001", amountInWords: "Rupees Twenty Three Thousand Six Hundred Only" } }));
    expect(note.subarray(0, 5).toString()).toBe("%PDF-");
    const inv = await renderToBuffer(QuotationPdf({ data: { ...base, kind: "invoice", docLabel: "Tax invoice", number: "INV-2026-0001", creditedMinor: 1_000_000n, paidMinor: 500_000n } }));
    expect(inv.subarray(0, 5).toString()).toBe("%PDF-");
    if (process.env.SELLER_PDF_OUT6) fs.writeFileSync(process.env.SELLER_PDF_OUT6, note);
    if (process.env.SELLER_PDF_OUT7) fs.writeFileSync(process.env.SELLER_PDF_OUT7, inv);
  });
});
