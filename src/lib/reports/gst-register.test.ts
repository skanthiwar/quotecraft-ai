import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { schema, type AppDb } from "@/db";
import { createDocument, setDocumentStatus } from "@/lib/documents/repo";
import { prepareDocument } from "@/lib/documents/prepare";
import { financialYearRange, gstRegister, monthRange, parseRange, registerCsv } from "./gst-register";

const line = (id: string, price: string, taxRate?: string) => ({ id, description: id, quantity: "1", unitPrice: price, ...(taxRate ? { taxRate } : {}) });
const form = (lines: ReturnType<typeof line>[], extra: Record<string, string> = {}) => ({
  currency: "INR",
  lines,
  discountKind: "none",
  discountValue: "",
  taxKind: "gst_intra",
  gstRatePercent: "18",
  ...extra,
});
const invoice = (date: string, f: unknown, client = "Sample Retail") => ({ type: "invoice", issueDate: date, dueDate: date, clientName: client, title: "Work", notes: "", form: f });
const credit = (date: string, invoiceId: string, f: unknown) => ({ type: "credit_note", issueDate: date, invoiceId, clientName: "Sample Retail", title: "Credit", notes: "", form: f });

describe("GST sales register (real migrations, in-memory Postgres)", () => {
  let db: AppDb;
  const ws: string[] = [];
  const users: string[] = [];

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    for (let i = 0; i < 3; i++) {
      await db.insert(schema.user).values({ id: `gr${i}`, name: "U", email: `gr${i}@example.com`, emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: `gr${i}` }).returning();
      ws.push(w.id);
      users.push(`gr${i}`);
    }
  });

  async function make(input: unknown, w: number, status?: "sent" | "paid" | "void") {
    const p = prepareDocument(input);
    if (!p.ok) throw new Error(`bad: ${p.error}`);
    const r = await createDocument(db, ws[w], users[w], p.doc);
    if (!r.ok) throw new Error("create failed");
    if (status) await setDocumentStatus(db, ws[w], r.id, status);
    return r.id;
  }

  it("takes every figure from the money engine, split CGST/SGST, with exact paise", async () => {
    // 1,00,000 at 18% (CGST 9,000 + SGST 9,000) and 50,000 at 5% (CGST 1,250 + SGST 1,250), mixed rates on one invoice
    await make(invoice("2026-05-10", form([line("a", "100000"), line("b", "50000", "5")])), 0, "sent");
    const reg = await gstRegister(db, ws[0], "2026-04-01", "2027-03-31");
    expect(reg.rows).toHaveLength(1);
    const r = reg.rows[0];
    expect(r.taxable).toBe(15_000_000n);
    expect(r.cgst).toBe(1_025_000n);
    expect(r.sgst).toBe(1_025_000n);
    expect(r.igst).toBe(0n);
    expect(r.total).toBe(r.taxable + r.cgst + r.sgst);
    expect(reg.byRate.map((x) => [x.rateBps, x.taxable, x.cgst + x.sgst])).toEqual([
      [500, 5_000_000n, 250_000n],
      [1800, 10_000_000n, 1_800_000n],
    ]);
  });

  it("rate rows add up to the document totals, with a discount and an odd paisa", async () => {
    await make(invoice("2026-06-01", form([line("a", "999.99"), line("b", "333.33", "12")], { discountKind: "percent", discountValue: "7.5" })), 1, "sent");
    const reg = await gstRegister(db, ws[1], "2026-04-01", "2027-03-31");
    const sum = (k: "taxable" | "cgst" | "sgst" | "igst") => reg.byRate.reduce((s, x) => s + x[k], 0n);
    expect(sum("taxable")).toBe(reg.totals.taxable);
    expect(sum("cgst")).toBe(reg.totals.cgst);
    expect(sum("sgst")).toBe(reg.totals.sgst);
    expect(reg.totals.total).toBe(reg.totals.taxable + reg.totals.cgst + reg.totals.sgst);
  });

  it("subtracts credit notes, leaves out drafts and handles IGST and no-GST documents", async () => {
    const w = 2;
    const inv = await make(invoice("2026-07-05", form([line("a", "10000")])), w, "sent"); // 10,000 + 1,800 CGST/SGST
    await make(credit("2026-07-20", inv, form([line("a", "4000")])), w, "sent"); // 4,000 + 720
    await make(credit("2026-07-21", inv, form([line("a", "100")])), w); // draft credit: left out
    await make(invoice("2026-07-06", form([line("a", "20000")], { taxKind: "gst_inter" }), "Other State Ltd"), w, "paid"); // IGST 3,600
    await make(invoice("2026-07-07", form([line("a", "500")], { taxKind: "none" })), w, "sent"); // no GST
    await make(invoice("2026-07-08", form([line("a", "777")])), w); // draft: left out
    await make(invoice("2026-07-09", form([line("a", "888")])), w, "void"); // cancelled by hand: left out
    const reg = await gstRegister(db, ws[w], "2026-07-01", "2026-07-31");
    expect(reg.rows.map((r) => r.kind)).toEqual(["invoice", "invoice", "invoice", "credit_note"]);
    expect(reg.totals.taxable).toBe(1_000_000n + 2_000_000n + 50_000n - 400_000n);
    expect(reg.totals.cgst).toBe(90_000n - 36_000n);
    expect(reg.totals.sgst).toBe(90_000n - 36_000n);
    expect(reg.totals.igst).toBe(360_000n);
    const cn = reg.rows.find((r) => r.kind === "credit_note")!;
    expect(cn.taxable).toBe(-400_000n);
    expect(reg.byMonth).toHaveLength(1);
    expect(reg.byMonth[0]).toMatchObject({ month: "2026-07", invoices: 3, creditNotes: 1 });
    expect(reg.byRate.find((x) => x.rateBps === 0)?.taxable).toBe(50_000n);
  });

  it("shows a cancelled invoice only when a credit note cancelled it, so the register nets to zero", async () => {
    const w = 0;
    const inv = await make(invoice("2027-01-10", form([line("a", "1000")])), w, "sent");
    await make(credit("2027-01-12", inv, form([line("a", "1000")])), w, "sent");
    await setDocumentStatus(db, ws[w], inv, "void");
    const reg = await gstRegister(db, ws[w], "2027-01-01", "2027-01-31");
    expect(reg.rows).toHaveLength(2);
    expect(reg.totals.total).toBe(0n);
  });

  it("filters by date range, inclusive at both ends", async () => {
    const a = await gstRegister(db, ws[2], "2026-07-05", "2026-07-05");
    expect(a.rows).toHaveLength(1);
    const b = await gstRegister(db, ws[2], "2026-07-06", "2026-07-06");
    expect(b.rows).toHaveLength(1);
    const none = await gstRegister(db, ws[2], "2026-08-01", "2026-08-31");
    expect(none.rows).toHaveLength(0);
  });

  it("never mixes workspaces", async () => {
    const reg = await gstRegister(db, ws[1], "2020-01-01", "2030-12-31");
    expect(reg.rows).toHaveLength(1);
    expect(reg.rows[0].clientName).toBe("Sample Retail");
    const total0 = (await gstRegister(db, ws[0], "2020-01-01", "2030-12-31")).rows.length;
    expect(total0).toBe(3); // the mixed-rate invoice, plus the cancelled invoice and its credit note
  });

  it("agrees, on every row, with the total the server saved when the document was created", async () => {
    // The same cross-check as against live data: recalculated register total == saved total_minor (credit notes as negatives).
    for (let w = 0; w < ws.length; w++) {
      const reg = await gstRegister(db, ws[w], "2000-01-01", "2100-12-31");
      for (const r of reg.rows) {
        const [saved] = await db.select({ t: schema.documents.totalMinor }).from(schema.documents).where(eq(schema.documents.id, r.id));
        expect(r.kind === "credit_note" ? -r.total : r.total).toBe(saved.t);
        expect(r.taxable + r.cgst + r.sgst + r.igst).toBe(r.total);
      }
    }
  });

  it("counts, rather than lists, documents that are not in rupees", async () => {
    await make(invoice("2026-09-01", form([line("a", "100")], { currency: "USD", taxKind: "none" })), 1, "sent");
    const reg = await gstRegister(db, ws[1], "2026-09-01", "2026-09-30");
    expect(reg.rows).toHaveLength(0);
    expect(reg.excluded.otherCurrency).toBe(1);
  });

  it("writes a CSV with signed rupees, and stops client names running as spreadsheet formulas", async () => {
    const w = 1;
    await make(invoice("2026-10-01", form([line("a", "100")]), '=HYPERLINK("http://x","hi"), Ltd'), w, "sent");
    const csv = registerCsv(await gstRegister(db, ws[w], "2026-10-01", "2026-10-31"));
    expect(csv.startsWith("\uFEFFDate,Document,Number,Client,Client GSTIN,Taxable value,CGST,SGST,IGST,Total")).toBe(true);
    expect(csv).toContain(`"'=HYPERLINK(""http://x"",""hi""), Ltd"`);
    expect(csv).toContain(",100.00,9.00,9.00,0.00,118.00");
    expect(csv.trimEnd().split("\r\n").pop()).toMatch(/^,,,Total,,100\.00,9\.00,9\.00,0\.00,118\.00$/);
  });

  it("writes negative amounts for credit notes in the CSV", async () => {
    const reg = await gstRegister(db, ws[2], "2026-07-01", "2026-07-31");
    expect(registerCsv(reg)).toContain("Credit note");
    expect(registerCsv(reg)).toContain("-4000.00,-360.00,-360.00,0.00,-4720.00");
  });
});

describe("register date helpers", () => {
  it("finds the Indian financial year", () => {
    expect(financialYearRange("2026-03-31")).toEqual({ from: "2025-04-01", to: "2026-03-31", label: "2025-26" });
    expect(financialYearRange("2026-04-01")).toEqual({ from: "2026-04-01", to: "2027-03-31", label: "2026-27" });
  });
  it("finds a month, including February in a leap year", () => {
    expect(monthRange("2028-02-10")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(monthRange("2026-12-25")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  });
  it("falls back to this financial year for a missing, invalid or back-to-front range", () => {
    const fy = { from: "2026-04-01", to: "2027-03-31" };
    expect(parseRange(undefined, undefined, "2026-12-25")).toEqual(fy);
    expect(parseRange("2026-13-01", "2026-12-31", "2026-12-25")).toEqual(fy);
    expect(parseRange("2026-12-31", "2026-12-01", "2026-12-25")).toEqual(fy);
    expect(parseRange(["x"], "2026-12-01", "2026-12-25")).toEqual(fy);
    expect(parseRange("2026-12-01", "2026-12-31", "2026-12-25")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  });
});
