import fs from "node:fs";
import { renderToBuffer } from "@react-pdf/renderer";
import { describe, expect, it } from "vitest";
import type { Statement } from "@/lib/statements/statement";
import { registerPdfFonts } from "./fonts";
import { StatementPdf } from "./statement-pdf";

const make = (n: number) => {
  const lines = Array.from({ length: n }, (_, i) => ({
    dateLabel: `${(i % 28) + 1} Jul 2026`,
    ref: i % 3 === 2 ? `RCT-2026-${String(i).padStart(4, "0")}` : `INV-2026-${String(i).padStart(4, "0")}`,
    detail: i % 3 === 2 ? "Against INV-2026-0001, upi" : "",
    kindLabel: i % 3 === 2 ? "Payment" : "Invoice",
    debit: i % 3 === 2 ? 0n : 1_180_000n,
    credit: i % 3 === 2 ? 500_000n : 0n,
    balance: BigInt(i + 1) * 100_000n,
  }));
  const statement: Statement = {
    clientId: "c", currency: "INR", from: "2026-04-01", to: "2027-03-31", opening: 6_800_000n, entries: [], invoiced: 123_456_700n, creditedNotes: 472_000n, received: 5_000_000n, closing: 7_508_000n,
    outstanding: [], aging: { notDue: 0n, d1to30: 1_180_000n, d31to60: 0n, d61to90: 6_328_000n, over90: 0n },
  };
  return { statement, lines };
};

describe("statement PDF", () => {
  it("renders a short statement to a valid PDF", async () => {
    registerPdfFonts();
    const { statement, lines } = make(4);
    const buf = await renderToBuffer(
      StatementPdf({
        data: {
          seller: { name: "Arista Digital", details: ["1 MG Road", "GSTIN: 27AAPFU0939F1ZV"] }, clientName: "Northwind Retail Pvt. Ltd.", clientDetails: ["88 Baner Road, Pune"],
          statement, fromLabel: "1 Apr 2026", toLabel: "31 Mar 2027", generatedLabel: "25 Dec 2026", lines,
          outstanding: [{ number: "INV-2026-0001", issueLabel: "10 Apr 2026", dueLabel: "25 Apr 2026", daysOverdue: 244, balance: 6_328_000n }, { number: "INV-2026-0002", issueLabel: "1 Jun 2026", dueLabel: "No due date", daysOverdue: 0, balance: 1_180_000n }],
        },
      }),
    );
    expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
    if (process.env.STATEMENT_PDF_OUT) fs.writeFileSync(process.env.STATEMENT_PDF_OUT, buf);
  });

  it("runs onto more pages when there are many lines, and an empty period still renders", async () => {
    registerPdfFonts();
    const { statement, lines } = make(70);
    const base = { seller: { name: "Arista Digital", details: [] }, clientName: "Northwind", statement, fromLabel: "1 Apr 2026", toLabel: "31 Mar 2027", generatedLabel: "25 Dec 2026", outstanding: [] };
    const long = await renderToBuffer(StatementPdf({ data: { ...base, lines } }));
    const empty = await renderToBuffer(StatementPdf({ data: { ...base, lines: [] } }));
    const pages = (b: Buffer) => (b.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    expect(pages(long)).toBeGreaterThan(1);
    expect(pages(empty)).toBe(1);
    if (process.env.STATEMENT_PDF_LONG_OUT) fs.writeFileSync(process.env.STATEMENT_PDF_LONG_OUT, long);
  });
});
