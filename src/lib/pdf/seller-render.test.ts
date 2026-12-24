import fs from "node:fs";
import { renderToBuffer } from "@react-pdf/renderer";
import { describe, expect, it } from "vitest";
import { calculateQuote } from "@/lib/money";
import { registerPdfFonts } from "./fonts";
import { QuotationPdf } from "./quotation-pdf";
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
          seller: { name: "Arista Digital", paymentDetails: "Bank: Example Bank\nA/c no: 1234567890\nIFSC: EXAM0001234\nUPI: arista@examplebank", terms: "50% advance, balance on delivery. Prices exclude third-party costs.", logo: logo ? { data: logo, format: "png" } : undefined, details: sellerDetails({ address: "1 MG Road", city: "Pune", state: "Maharashtra", pincode: "411001", gstin: "27AAPFU0939F1ZV", email: "hi@arista.example", phone: "+91 98765 43210", website: null }) },
          clientName: "Northwind Retail Pvt. Ltd.", clientDetails: sellerDetails({ address: "88 Baner Road", city: "Pune", state: "Maharashtra", pincode: "411045", gstin: "27AAPFU0939F1ZV", email: "ap@northwind.example", phone: null, website: null }), title: "Website redesign", notes: "Prices are valid for the period shown.", number: "QT-2026-0007", currency: "INR", issueDate: "1 Jan 2026", validUntil: "31 Jan 2026",
          lines: [{ description: "UI/UX design", quantity: "1", unitPrice: 4_500_000n, amount: 4_500_000n }], result,
        },
      }),
    );
    expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
    if (out) fs.writeFileSync(out, buf);
  });
});
