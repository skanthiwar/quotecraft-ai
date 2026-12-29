import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { renderToBuffer } from "@react-pdf/renderer";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";

let db: AppDb;
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

import { PublicDocumentView } from "@/components/share/public-document-view";
import { clientSchema } from "@/lib/clients/validation";
import { createClient, getClient, listClientOptions, updateClient } from "@/lib/clients/repo";
import { prepareDocument } from "@/lib/documents/prepare";
import { createDocument, setDocumentStatus, updateDocument } from "@/lib/documents/repo";
import { recordPayment } from "@/lib/payments/repo";
import { registerPdfFonts } from "@/lib/pdf/fonts";
import { QuotationPdf } from "@/lib/pdf/quotation-pdf";
import { calculateQuote } from "@/lib/money/quote";
import { CURRENCIES, MoneyError, formatMoney, isCurrencyCode, localeForCurrency, parseRate, rateLabel, toInrMinor } from "@/lib/money";
import { computeQuoteForm, inrValue, withoutRate, type QuoteForm } from "@/lib/quotation/compute-form";
import { foreignLines } from "@/lib/quotation/fx-text";
import { gstr1 } from "@/lib/reports/gstr1";
import { createOrRotateShare, findByToken } from "@/lib/share/repo";
import { loadPublicDocument } from "@/lib/share/public-document";

const form = (extra: Partial<QuoteForm> = {}): QuoteForm => ({
  currency: "USD",
  lines: [{ id: "a", description: "Design work", quantity: "1", unitPrice: "1000" }],
  discountKind: "none",
  discountValue: "",
  taxKind: "none",
  gstRatePercent: "18",
  ...extra,
});

describe("the currency list and how money is shown", () => {
  it("has each currency once, and knows its own", () => {
    const codes = CURRENCIES.map((c) => c.code);
    expect(codes).toEqual(["INR", "USD", "EUR", "GBP", "AED", "AUD", "CAD", "SGD"]);
    expect(new Set(codes).size).toBe(codes.length);
    for (const c of codes) expect(isCurrencyCode(c)).toBe(true);
    for (const c of ["", "inr", "JPY", "XYZ", "USD "]) expect(isCurrencyCode(c)).toBe(false);
  });

  it("groups digits the way each currency's readers expect (lakhs only for rupees)", () => {
    expect(formatMoney(123456700n, "INR")).toBe("₹12,34,567.00");
    expect(formatMoney(123456700n, "USD")).toBe("$1,234,567.00");
    expect(formatMoney(123456700n, "GBP")).toBe("£1,234,567.00");
    expect(formatMoney(123456700n, "EUR")).toBe("€1,234,567.00");
    expect(localeForCurrency("INR")).toBe("en-IN");
    expect(localeForCurrency("USD")).toBe("en-US");
    expect(localeForCurrency("ZZZ")).toBe("en-IN"); // unknown: the old behaviour
    expect(formatMoney(-5000n, "USD")).toBe("-$50.00");
    // the four dollar currencies must be told apart on a document
    const dollars = ["USD", "AUD", "CAD", "SGD"].map((c) => formatMoney(123450n, c));
    expect(dollars).toEqual(["$1,234.50", "A$1,234.50", "CA$1,234.50", "SGD\u00a01,234.50"]);
    expect(new Set(dollars).size).toBe(4);
    // every listed currency prints only characters the PDF font has (Latin, plus the rupee sign handled separately)
    for (const c of CURRENCIES) expect(formatMoney(123450n, c.code)).toMatch(/^[\u0020-\u007e\u00a0\u00a3\u20ac\u20b9]+$/);
    // an explicit locale still wins
    expect(formatMoney(123456700n, "USD", "en-IN")).toBe("$12,34,567.00");
    // every listed currency formats without throwing
    for (const c of CURRENCIES) expect(formatMoney(1n, c.code)).toMatch(/0\.01/);
  });
});

describe("the owner's exchange rate and the rupee value", () => {
  it("reads a plain rate with up to four decimals", () => {
    expect(parseRate("83.25")).toBe(832_500n);
    expect(parseRate(" 83 ")).toBe(830_000n);
    expect(parseRate("0.0001")).toBe(1n);
    expect(parseRate("83.2512")).toBe(832_512n);
  });

  it("refuses anything else, with plain advice", () => {
    for (const bad of ["", "abc", "83,25", "-1", "1e3", "₹83"]) expect(() => parseRate(bad)).toThrow(MoneyError);
    expect(() => parseRate("0")).toThrow(/more than zero/);
    expect(() => parseRate("83.12345")).toThrow(/at most 4 decimal places/);
    expect(() => parseRate("100000.0001")).toThrow(/too large/);
    expect(parseRate("100000")).toBe(1_000_000_000n);
  });

  it("works out the rupee value in whole paise, rounded half up once", () => {
    // $1,000.00 at 83.25 = ₹83,250.00
    expect(toInrMinor(100_000n, "USD", parseRate("83.25"))).toBe(8_325_000n);
    // 1 cent = 0.8325 rupees = 83.25 paise -> 83 ; 3 cents = 249.75 paise -> 250
    expect(toInrMinor(1n, "USD", parseRate("83.25"))).toBe(83n);
    expect(toInrMinor(3n, "USD", parseRate("83.25"))).toBe(250n);
    // exactly half rounds up: 1 cent at 0.5 rupees = 0.5 paise -> 1
    expect(toInrMinor(1n, "USD", parseRate("0.5"))).toBe(1n);
    expect(toInrMinor(0n, "USD", parseRate("83.25"))).toBe(0n);
    // a four-decimal rate on a big amount stays exact (no floating point)
    expect(toInrMinor(123_456_789_012n, "EUR", parseRate("90.1234"))).toBe(11_126_345_578_844n);
  });

  it("prints the stored rate without noise", () => {
    expect(rateLabel(832_500n)).toBe("83.25");
    expect(rateLabel(830_000n)).toBe("83");
    expect(rateLabel(1n)).toBe("0.0001");
    expect(rateLabel(832_512n)).toBe("83.2512");
  });
});

describe("the form with a foreign currency", () => {
  it("accepts any listed currency and keeps GST maths untouched", () => {
    for (const c of CURRENCIES) expect(computeQuoteForm(form({ currency: c.code })).ok).toBe(true);
    const usd = computeQuoteForm(form({ taxKind: "gst_inter", gstRatePercent: "18" }));
    expect(usd.ok && usd.result.total).toBe(118_000n); // $1,180.00: IGST still works if the owner chooses it
  });

  it("checks the rate and date only for foreign documents", () => {
    const bad = computeQuoteForm(form({ fxRate: "eighty" }));
    expect(!bad.ok && bad.errors.fx).toMatch(/plain number/);
    const badDate = computeQuoteForm(form({ fxRate: "83.25", fxDate: "2026-02-30" }));
    expect(!badDate.ok && badDate.errors.fxDate).toMatch(/valid date/);
    // blank is always fine; a rupee document ignores the boxes completely
    expect(computeQuoteForm(form({ fxRate: "" })).ok).toBe(true);
    expect(computeQuoteForm(form({ currency: "INR", fxRate: "eighty", fxDate: "nope" })).ok).toBe(true);
  });

  it("works out the rupee value on the server, or says nothing", () => {
    const f = form({ fxRate: "83.25", fxDate: "2026-12-10" });
    expect(inrValue(f, 100_000n)).toEqual({ rate: 832_500n, inr: 8_325_000n, date: "2026-12-10" });
    expect(inrValue(form({ fxRate: "83.25" }), 100_000n)?.date).toBeNull();
    expect(inrValue(form(), 100_000n)).toBeNull(); // no rate typed
    expect(inrValue(form({ fxRate: "oops" }), 100_000n)).toBeNull(); // invalid rate
    expect(inrValue(form({ currency: "INR", fxRate: "83.25" }), 100_000n)).toBeNull(); // rupees need no conversion
  });

  it("never carries an old rate into a new document", () => {
    const f = withoutRate(form({ fxRate: "83.25", fxDate: "2026-12-10", taxNote: "Export under LUT" }));
    expect(f.fxRate).toBeUndefined();
    expect(f.fxDate).toBeUndefined();
    expect(f.taxNote).toBe("Export under LUT"); // the wording is not date-specific
  });

  it("is saved as typed, and an unlisted currency is refused", () => {
    const send = (over: object) => prepareDocument({ type: "invoice", issueDate: "2026-12-10", dueDate: "2027-01-10", clientName: "Acme Inc", title: "Design", notes: "", form: { ...form(), ...over } });
    const ok = send({ fxRate: "83.25", fxDate: "2026-12-10", taxNote: "Export under LUT" });
    expect(ok.ok && ok.doc.currency).toBe("USD");
    expect(ok.ok && ok.doc.totalMinor).toBe(100_000n);
    expect((ok.ok && (ok.doc.content as { form: QuoteForm }).form.fxRate)).toBe("83.25");
    expect((ok.ok && (ok.doc.content as { form: QuoteForm }).form.taxNote)).toBe("Export under LUT");
    expect(send({ currency: "AED" }).ok).toBe(true);
    expect(send({ currency: "JPY" }).ok).toBe(false);
    expect(send({ taxNote: "x".repeat(201) }).ok).toBe(false);
    expect(send({ fxRate: "abc" }).ok).toBe(false);
  });
});

describe("the lines printed under the totals", () => {
  it("shows the rupee value with the owner's own rate, and the tax note", () => {
    const l = foreignLines(form({ fxRate: "83.25", fxDate: "2026-12-10", taxNote: " Export under LUT " }), 100_000n);
    expect(l.taxNote).toBe("Export under LUT");
    expect(l.inrLine).toBe("Value in rupees: ₹83,250.00, at the supplier's rate of ₹83.25 per USD as on 10 Dec 2026.");
    expect(foreignLines(form(), 100_000n)).toEqual({});
    expect(foreignLines(form({ currency: "INR", fxRate: "83.25" }), 100_000n)).toEqual({});
  });

  it("is in the PDF without breaking it", async () => {
    registerPdfFonts();
    const f = form({ fxRate: "83.25", taxNote: "Supply meant for export under LUT without payment of IGST." });
    const out = computeQuoteForm(f);
    if (!out.ok) throw new Error("form");
    const buf = await renderToBuffer(
      QuotationPdf({
        data: {
          seller: { name: "Arista Digital", details: [] }, clientName: "Acme Inc", title: "Design", notes: "", currency: "USD", issueDate: "10 Dec 2026",
          lines: [{ description: "Design work", quantity: "1", unitPrice: 100_000n, amount: 100_000n }], result: out.result, ...foreignLines(f, out.result.total),
        },
      }),
    );
    expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
    if (process.env.FX_PDF_OUT) fs.writeFileSync(process.env.FX_PDF_OUT, buf);
  });

  it("totals stay exact when calculated directly", () => {
    const r = calculateQuote({ lines: [{ id: "1", quantity: "3", unitPrice: 33_333n }], discount: { kind: "none" }, tax: { kind: "none" } });
    expect(r.total).toBe(99_999n);
  });
});

describe("clients, saved documents and reports (real migrations, in-memory Postgres)", () => {
  let ws = "";
  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    await db.insert(schema.user).values({ id: "mc0", name: "U", email: "mc0@example.com", emailVerified: true });
    const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: "mc0" }).returning();
    ws = w.id;
    await db.insert(schema.businessProfiles).values({ workspaceId: ws, businessName: "Studio", gstin: "27AAAAA0000A1Z5", state: "Maharashtra" });
  });

  const blank = { name: "Acme Inc", email: "", phone: "", gstin: "", address: "", city: "", state: "", pincode: "", notes: "" };

  it("a client's usual currency: blank and INR both mean rupees, others must be listed", async () => {
    expect(clientSchema.parse({ ...blank }).currency).toBeNull(); // older callers that send no currency
    expect(clientSchema.parse({ ...blank, currency: "" }).currency).toBeNull();
    expect(clientSchema.parse({ ...blank, currency: "inr" }).currency).toBeNull();
    expect(clientSchema.parse({ ...blank, currency: " usd " }).currency).toBe("USD");
    expect(clientSchema.safeParse({ ...blank, currency: "JPY" }).success).toBe(false);
    expect(clientSchema.safeParse({ ...blank, currency: "euros" }).success).toBe(false);

    const made = await createClient(db, ws, clientSchema.parse({ ...blank, currency: "GBP" }));
    if (!made.ok) throw new Error("create failed");
    expect((await getClient(db, ws, made.id))?.currency).toBe("GBP");
    expect((await listClientOptions(db, ws)).find((c) => c.id === made.id)?.currency).toBe("GBP");
    expect(await updateClient(db, ws, made.id, clientSchema.parse({ ...blank, currency: "" }))).toBe(true);
    expect((await getClient(db, ws, made.id))?.currency).toBeNull();
    // another workspace never sees this client's currency
    const [w2] = await db.insert(schema.workspaces).values({ name: "W2", ownerUserId: "mc0" }).returning();
    expect(await getClient(db, w2.id, made.id)).toBeNull();
  });

  const invoiceBody = (over: Partial<QuoteForm> = {}, extra: object = {}) => ({
    type: "invoice", issueDate: "2026-12-10", dueDate: "2027-01-10", clientName: "Acme Inc", title: "Design", notes: "", form: form(over), ...extra,
  });
  async function make(over: Partial<QuoteForm> = {}) {
    const p = prepareDocument(invoiceBody(over));
    if (!p.ok) throw new Error(`bad: ${p.error}`);
    const r = await createDocument(db, ws, "mc0", p.doc);
    if (!r.ok) throw new Error("create failed");
    return { id: r.id, body: invoiceBody };
  }
  const resave = async (id: string, over: Partial<QuoteForm>) => {
    const p = prepareDocument(invoiceBody(over));
    if (!p.ok) throw new Error("bad");
    return updateDocument(db, ws, id, p.doc);
  };

  it("the currency of a draft can change, and the total is stored in the new one", async () => {
    const { id } = await make();
    expect(await resave(id, { currency: "EUR" })).toBe("ok");
    const [row] = await db.select().from(schema.documents).where((await import("drizzle-orm")).eq(schema.documents.id, id));
    expect(row.currency).toBe("EUR");
    expect(row.totalMinor).toBe(100_000n);
  });

  it("is locked once the document has been sent", async () => {
    const { id } = await make();
    await setDocumentStatus(db, ws, id, "sent");
    expect(await resave(id, { currency: "EUR" })).toBe("currency_locked");
    expect(await resave(id, { currency: "USD", lines: [{ id: "a", description: "Design work", quantity: "2", unitPrice: "1000" }] })).toBe("ok"); // other edits still work
  });

  it("is locked while a draft has a payment recorded against it", async () => {
    const { id } = await make();
    await setDocumentStatus(db, ws, id, "sent");
    const paid = await recordPayment(db, ws, "mc0", { documentId: id, amountMinor: 50_000n, paidOn: "2026-12-12", method: "bank_transfer", note: "" });
    expect(paid.ok).toBe(true);
    await setDocumentStatus(db, ws, id, "draft");
    expect(await resave(id, { currency: "GBP" })).toBe("currency_locked");
  });

  it("is locked while a credit note points at the invoice", async () => {
    const { id } = await make();
await setDocumentStatus(db, ws, id, "sent"); // a credit note needs an issued invoice
    const cn = prepareDocument({ type: "credit_note", invoiceId: id, issueDate: "2026-12-11", clientName: "Acme Inc", title: "Refund", notes: "", form: form({ lines: [{ id: "a", description: "Refund", quantity: "1", unitPrice: "100" }] }) });
    if (!cn.ok) throw new Error("bad credit note");
    expect((await createDocument(db, ws, "mc0", cn.doc)).ok).toBe(true);
    await setDocumentStatus(db, ws, id, "draft"); // back to draft, so only the credit note keeps the currency locked
    expect(await resave(id, { currency: "EUR" })).toBe("currency_locked");
    // and a credit note cannot be written in a different currency from its invoice
    const other = prepareDocument({ type: "credit_note", invoiceId: id, issueDate: "2026-12-11", clientName: "Acme Inc", title: "Refund", notes: "", form: form({ currency: "EUR", lines: [{ id: "a", description: "Refund", quantity: "1", unitPrice: "1" }] }) });
    if (!other.ok) throw new Error("bad");
    await setDocumentStatus(db, ws, id, "sent");
    const r = await createDocument(db, ws, "mc0", other.doc);
    expect(!r.ok && r.reason).toBe("credit_invoice");
  });

  it("shows the rupee value and tax note on the shared page, and still no rupee-only payment tools", async () => {
    const { id } = await make({ fxRate: "83.25", fxDate: "2026-12-10", taxNote: "Supply meant for export under LUT without payment of IGST." });
    await setDocumentStatus(db, ws, id, "sent");
    const s = await createOrRotateShare(db, ws, id);
    if (!s.ok) throw new Error("no share");
    const pub = (await loadPublicDocument((await findByToken(db, s.share.token))!))!;
    expect(pub.pdf.currency).toBe("USD");
    expect(pub.pdf.amountInWords).toBeUndefined();
    expect(pub.upi).toBeFalsy();
    expect(pub.payNow).toBeFalsy();
    const html = renderToStaticMarkup(createElement(PublicDocumentView, { doc: pub, token: s.share.token, beacon: false }));
    expect(html).toContain("$1,000.00");
    expect(html).toContain("Value in rupees: ₹83,250.00");
    expect(html).toContain("export under LUT");
  });

  it("GSTR-1 still leaves foreign documents out and says how many", async () => {
    await make();
    const g = await gstr1(db, ws, "2026-12-01", "2026-12-31");
    expect(g.counts.otherCurrency).toBeGreaterThan(0);
    expect(g.issues.some((i) => /not in rupees/.test(i.message))).toBe(true);
  });
});
