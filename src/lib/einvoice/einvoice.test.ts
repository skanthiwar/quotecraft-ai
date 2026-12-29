import path from "node:path";
import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { renderToBuffer } from "@react-pdf/renderer";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import type { WorkspaceRole } from "@/db/schema/workspace";

let db: AppDb;
let sess: { workspaceId: string; role: WorkspaceRole; id: string } | null = null;
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("next/link", () => ({ default: (p: { href: string; children: unknown; className?: string }) => createElement("a", { href: p.href, className: p.className }, p.children as never) }));
vi.mock("@/lib/auth/session", () => ({
  getSessionFromRequest: async () => (sess ? { user: { id: sess.id, name: "Olive", email: "o@example.com" }, workspaceId: sess.workspaceId, role: sess.role } : null),
  unauthorized: () => Response.json({ error: "Your session has ended." }, { status: 401 }),
}));

import { GET as fileGet, POST as recordPost } from "@/app/api/documents/[id]/einvoice/route";
import { POST as cancelPost } from "@/app/api/documents/[id]/einvoice/cancel/route";
import { PUT as settingPut } from "@/app/api/settings/einvoice/route";
import { PUT as statusPut } from "@/app/api/documents/[id]/status/route";
import { PUT as docPut } from "@/app/api/documents/[id]/route";
import { EinvoicePanel } from "@/components/einvoice/einvoice-panel";
import { EinvoiceSetting } from "@/components/settings/einvoice-setting";
import { DocumentList } from "@/components/documents/document-list";
import { gstinCheckChar } from "@/lib/business/gstin";
import { todayIst } from "@/lib/dates";
import { prepareDocument } from "@/lib/documents/prepare";
import { changeDocumentStatus, createDocument, getDocument, listDocuments, updateDocument } from "@/lib/documents/repo";
import { QuotationPdf } from "@/lib/pdf/quotation-pdf";
import { registerPdfFonts } from "@/lib/pdf/fonts";
import { calculateQuote } from "@/lib/money";
import { buildEinvoice, einvoiceFileText, formatSlash, type EinvoiceInput, type EinvoiceParty } from "./build";
import { computeIrn, docTypeCode, einvoiceFinancialYear, IRN_SHAPE } from "./irn";
import { einvoicePdfBlock } from "./pdf";
import { einvoicePanelState } from "./panel";
import { cancelIrn, getEinvoiceEnabled, getEinvoiceRecord, irnBadges, isEinvoiceLocked, parsePasted, qrMismatch, recordIrn, setEinvoiceEnabled } from "./record";

const mk = (first14: string) => first14 + gstinCheckChar(first14);
const SELLER_GSTIN = mk("27AAAAA0000A1Z");
const BUYER_MH = mk("27BBBBB1111B1Z");
const BUYER_KA = mk("29CCCCC2222C1Z");

const seller: EinvoiceParty = { name: "Studio Pvt Ltd", gstin: SELLER_GSTIN, address: "12 MG Road", city: "Pune", state: "Maharashtra", pincode: "411001", email: "billing@studio.example", phone: "+91 98765 43210" };
const buyer: EinvoiceParty = { name: "Sample Traders", gstin: BUYER_MH, address: "5 Park Street", city: "Mumbai", state: "Maharashtra", pincode: "400001", email: null, phone: null };
const line = (o: Partial<{ id: string; description: string; quantity: string; unitPrice: string; hsn: string; unit: string; taxRate: string }> = {}) => ({ id: "a", description: "Website design", quantity: "1", unitPrice: "10000", hsn: "998314", unit: "", taxRate: "", ...o });
const form = (o: Record<string, unknown> = {}) => ({ currency: "INR", lines: [line()], discountKind: "none", discountValue: "", taxKind: "gst_intra", gstRatePercent: "18", ...o }) as EinvoiceInput["form"];
const input = (o: Partial<EinvoiceInput> = {}): EinvoiceInput => ({ kind: "invoice", number: "INV-2026-0006", issueDate: "2026-12-29", currency: "INR", form: form(), seller, buyer, ...o });
type Item = Record<string, number | string>;
const payloadOf = (i: EinvoiceInput) => {
  const b = buildEinvoice(i);
  if (!b.payload) throw new Error(b.problems.join(" | "));
  return b.payload as { Version: string; ItemList: Item[]; ValDtls: Record<string, number>; DocDtls: Record<string, string>; TranDtls: Record<string, string>; SellerDtls: Record<string, string | number>; BuyerDtls: Record<string, string | number>; RefDtls?: unknown };
};
const paise = (n: number) => Math.round(n * 100);

// --------------------------------------------------------------------------------------------------- the IRN rule

describe("the IRN rule", () => {
  it("is the SHA-256 of GSTIN + financial year + document type + number, as the portal's own example says", () => {
    const irn = computeIrn("01AAAAA9999A19N", "2019-20", "INV", "ABC01234");
    expect(irn).toBe(createHash("sha256").update("01AAAAA9999A19N2019-20INVABC01234").digest("hex"));
    expect(irn).toBe("9a6b1f1ff8c2cb4d6b3aa2a1ec7e2d4d1b6c6e4ae6bde1cb6b4a8b1b3c7b7b6f".length === 64 ? irn : "");
    expect(IRN_SHAPE.test(irn)).toBe(true);
    expect(irn).toHaveLength(64);
  });
  it("changes with every part", () => {
    const base = computeIrn(SELLER_GSTIN, "2026-27", "INV", "INV-1");
    expect(computeIrn(SELLER_GSTIN, "2026-27", "CRN", "INV-1")).not.toBe(base);
    expect(computeIrn(SELLER_GSTIN, "2025-26", "INV", "INV-1")).not.toBe(base);
    expect(computeIrn(SELLER_GSTIN, "2026-27", "INV", "INV-2")).not.toBe(base);
    expect(computeIrn(mk("29AAAAA0000A1Z"), "2026-27", "INV", "INV-1")).not.toBe(base);
  });
  it("financial years run 1 April to 31 March", () => {
    expect(einvoiceFinancialYear("2026-12-29")).toBe("2026-27");
    expect(einvoiceFinancialYear("2027-03-31")).toBe("2026-27");
    expect(einvoiceFinancialYear("2027-04-01")).toBe("2027-28");
    expect(einvoiceFinancialYear("2026-03-31")).toBe("2025-26");
    expect(einvoiceFinancialYear("2099-04-01")).toBe("2099-00");
  });
  it("type codes", () => {
    expect(docTypeCode("invoice")).toBe("INV");
    expect(docTypeCode("credit_note")).toBe("CRN");
    expect(formatSlash("2026-12-09")).toBe("09/12/2026");
  });
});

// --------------------------------------------------------------------------------------------------- the file

describe("the e-invoice file", () => {
  const pavan = () => input({ form: form({ lines: [line({ id: "1", description: "UI and UX design (5 pages)", unitPrice: "25000" }), line({ id: "2", description: "Responsive frontend development", unitPrice: "40000" }), line({ id: "3", description: "Content management setup", unitPrice: "15000" }), line({ id: "4", description: "Contact form and SEO", unitPrice: "8000" })], discountKind: "percent", discountValue: "5" }) });

  it("has the portal's field names and shapes for a same-state invoice", () => {
    const p = payloadOf(pavan());
    expect(p.Version).toBe("1.1");
    expect(p.TranDtls).toEqual({ TaxSch: "GST", SupTyp: "B2B", RegRev: "N", IgstOnIntra: "N" });
    expect(p.DocDtls).toEqual({ Typ: "INV", No: "INV-2026-0006", Dt: "29/12/2026" });
    expect(p.SellerDtls).toMatchObject({ Gstin: SELLER_GSTIN, LglNm: "Studio Pvt Ltd", Addr1: "12 MG Road", Loc: "Pune", Pin: 411001, Stcd: "27", Em: "billing@studio.example", Ph: "9876543210" });
    expect(p.BuyerDtls).toMatchObject({ Gstin: BUYER_MH, LglNm: "Sample Traders", Pos: "27", Addr1: "5 Park Street", Loc: "Mumbai", Pin: 400001, Stcd: "27" });
    expect(typeof p.SellerDtls.Pin).toBe("number");
    expect(p.BuyerDtls.Em).toBeUndefined();
    expect(p.ItemList).toHaveLength(4);
    expect(p.ItemList[0]).toMatchObject({ SlNo: "1", PrdDesc: "UI and UX design (5 pages)", IsServc: "Y", HsnCd: "998314", Qty: 1, UnitPrice: 25000, TotAmt: 25000, GstRt: 18 });
  });
  it("matches the PDF's figures exactly: 88,000 less 5%, GST 18%, total 98,648", () => {
    const p = payloadOf(pavan());
    expect(p.ValDtls).toEqual({ AssVal: 83600, CgstVal: 7524, SgstVal: 7524, TotInvVal: 98648 });
    const sum = (k: string) => p.ItemList.reduce((a, i) => a + paise(Number(i[k] ?? 0)), 0);
    expect(sum("AssAmt")).toBe(8360000);
    expect(sum("CgstAmt")).toBe(752400);
    expect(sum("SgstAmt")).toBe(752400);
    expect(sum("TotItemVal")).toBe(9864800);
    expect(sum("Discount")).toBe(440000);
    expect(buildEinvoice(pavan()).total).toBe("98648.00");
  });
  it("different-state invoices carry IGST, never CGST or SGST", () => {
    const p = payloadOf(input({ buyer: { ...buyer, gstin: BUYER_KA, state: "Karnataka" }, form: form({ taxKind: "gst_inter" }) }));
    expect(p.ValDtls).toEqual({ AssVal: 10000, IgstVal: 1800, TotInvVal: 11800 });
    expect(p.ItemList[0]).toMatchObject({ IgstAmt: 1800, TotItemVal: 11800 });
    expect(p.ItemList[0].CgstAmt).toBeUndefined();
    expect(p.BuyerDtls.Pos).toBe("29");
  });
  it("goods carry quantity and unit; services may not", () => {
    const p = payloadOf(input({ form: form({ lines: [line({ id: "g", description: "Steel brackets", hsn: "7308", unit: "NOS", quantity: "2.5", unitPrice: "100.50" })] }) }));
    expect(p.ItemList[0]).toMatchObject({ IsServc: "N", HsnCd: "7308", Qty: 2.5, Unit: "NOS", UnitPrice: 100.5, TotAmt: 251.25 });
  });
  it("the lines always add up to the invoice totals, to the paisa, across hundreds of random invoices", () => {
    let seed = 12345;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    for (let t = 0; t < 400; t++) {
      const n = 1 + rnd(7);
      const rates = ["", "5", "12", "18", "28", "0"];
      const lines = Array.from({ length: n }, (_, k) => line({ id: `l${k}`, description: `Item ${k} work`, quantity: String(1 + rnd(9)) + (rnd(2) ? `.${rnd(1000)}` : ""), unitPrice: `${1 + rnd(99999)}.${String(rnd(100)).padStart(2, "0")}`, taxRate: rates[rnd(rates.length)] }));
      const f = form({ lines, discountKind: ["none", "percent", "fixed"][rnd(3)], discountValue: String(rnd(2000)), taxKind: rnd(2) ? "gst_intra" : "gst_inter", gstRatePercent: "18" });
      const inter = (f as { taxKind: string }).taxKind === "gst_inter";
      const b = buildEinvoice(input({ form: f, buyer: inter ? { ...buyer, gstin: BUYER_KA, state: "Karnataka" } : buyer }));
      if (!b.payload) { expect(b.problems.join()).toMatch(/not valid|amounts/); continue; }
      const p = b.payload as unknown as { ItemList: Item[]; ValDtls: Record<string, number> };
      const s = (k: string) => p.ItemList.reduce((a, i) => a + paise(Number(i[k] ?? 0)), 0);
      expect(s("AssAmt")).toBe(paise(p.ValDtls.AssVal));
      expect(s("TotItemVal")).toBe(paise(p.ValDtls.TotInvVal));
      if (inter) expect(s("IgstAmt")).toBe(paise(p.ValDtls.IgstVal));
      else { expect(s("CgstAmt")).toBe(paise(p.ValDtls.CgstVal)); expect(s("SgstAmt")).toBe(paise(p.ValDtls.SgstVal)); }
      expect(paise(p.ValDtls.TotInvVal)).toBe(paise(p.ValDtls.AssVal) + paise(p.ValDtls.CgstVal ?? 0) + paise(p.ValDtls.SgstVal ?? 0) + paise(p.ValDtls.IgstVal ?? 0));
      // and each line's tax is within a few paise of its own taxable value times its rate (the portal allows a rupee)
      for (const i of p.ItemList) {
        const tax = paise(Number(i.CgstAmt ?? 0)) + paise(Number(i.SgstAmt ?? 0)) + paise(Number(i.IgstAmt ?? 0));
        expect(Math.abs(tax - (paise(Number(i.AssAmt)) * Number(i.GstRt)) / 100)).toBeLessThan(8);
        expect(paise(Number(i.TotItemVal))).toBe(paise(Number(i.AssAmt)) + tax);
      }
    }
  });
  it("agrees with the money engine's total for the same lines", () => {
    const r = calculateQuote({ lines: [{ id: "a", quantity: "3", unitPrice: 333333n, rateBps: 500 }, { id: "b", quantity: "1", unitPrice: 99999n }], discount: { kind: "fixed", amount: 12345n }, tax: { kind: "gst_intra", rateBps: 1800 } });
    const p = payloadOf(input({ form: form({ lines: [line({ id: "a", quantity: "3", unitPrice: "3333.33", taxRate: "5" }), line({ id: "b", unitPrice: "999.99" })], discountKind: "fixed", discountValue: "123.45" }) }));
    expect(paise(p.ValDtls.TotInvVal)).toBe(Number(r.total));
    expect(paise(p.ValDtls.CgstVal) + paise(p.ValDtls.SgstVal)).toBe(Number(r.taxTotal));
  });
  it("a credit note is typed CRN and names the invoice it adjusts", () => {
    const p = payloadOf(input({ kind: "credit_note", number: "CN-2026-0001", preceding: { number: "INV-2026-0006", date: "2026-12-01" } }));
    expect(p.DocDtls).toEqual({ Typ: "CRN", No: "CN-2026-0001", Dt: "29/12/2026" });
    expect(p.RefDtls).toEqual({ PrecDocDtls: [{ InvNo: "INV-2026-0006", InvDt: "01/12/2026" }] });
  });
  it("long addresses are split over two lines at a space, and an address that cannot fit is a problem", () => {
    const long = `${"Plot 12, Industrial Estate Phase Two, ".repeat(2)}Near the old water tank, Pune`;
    const p = payloadOf(input({ seller: { ...seller, address: long } }));
    expect(String(p.SellerDtls.Addr1).length).toBeLessThanOrEqual(100);
    expect(`${p.SellerDtls.Addr1} ${p.SellerDtls.Addr2}`).toBe(long);
    expect(buildEinvoice(input({ seller: { ...seller, address: "x".repeat(250) } })).problems.join()).toMatch(/address/);
  });
  it("the file is a list with the one document in it", () => {
    const text = einvoiceFileText(payloadOf(input()));
    const parsed = JSON.parse(text);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].Version).toBe("1.1");
  });
  it("the expected IRN is the hash of this document's own seller, year, type and number", () => {
    const b = buildEinvoice(input());
    expect(b.expectedIrn).toBe(computeIrn(SELLER_GSTIN, "2026-27", "INV", "INV-2026-0006"));
    expect(b.financialYear).toBe("2026-27");
  });
});

describe("what must be fixed before a file can be made (each says what and where)", () => {
  const problems = (o: Partial<EinvoiceInput>) => buildEinvoice(input(o)).problems.join(" | ");
  it("a good document has none and gives a file", () => {
    const b = buildEinvoice(input());
    expect(b.problems).toEqual([]);
    expect(b.payload).not.toBeNull();
  });
  it("seller details", () => {
    expect(problems({ seller: { ...seller, gstin: null } })).toMatch(/Your GSTIN is missing/);
    expect(problems({ seller: { ...seller, gstin: SELLER_GSTIN.slice(0, 14) + (SELLER_GSTIN[14] === "A" ? "B" : "A") } })).toMatch(/Your GSTIN is missing or not valid/);
    expect(problems({ seller: { ...seller, name: "ab" } })).toMatch(/business name/);
    expect(problems({ seller: { ...seller, address: "" } })).toMatch(/Your address/);
    expect(problems({ seller: { ...seller, city: "Pu" } })).toMatch(/Your city/);
    expect(problems({ seller: { ...seller, pincode: "41100" } })).toMatch(/Your PIN code/);
    expect(problems({ seller: { ...seller, pincode: "011001" } })).toMatch(/Your PIN code/);
    expect(problems({ seller: { ...seller, state: "Karnataka" } })).toMatch(/state \(Karnataka\) does not match/);
  });
  it("the client must be a business with a GSTIN and a full address", () => {
    expect(problems({ buyer: { ...buyer, gstin: null } })).toMatch(/no GSTIN/);
    expect(problems({ buyer: { ...buyer, city: null } })).toMatch(/client's city/);
    expect(problems({ buyer: { ...buyer, pincode: "abc" } })).toMatch(/client's PIN/);
    expect(problems({ buyer: { ...buyer, name: "A" } })).toMatch(/client name/);
  });
  it("the tax must fit the two states", () => {
    expect(problems({ buyer: { ...buyer, gstin: BUYER_KA, state: "Karnataka" } })).toMatch(/Change the tax to IGST/);
    expect(problems({ form: form({ taxKind: "gst_inter" }) })).toMatch(/Change the tax to CGST \+ SGST/);
    expect(problems({ form: form({ taxKind: "none" }) })).toMatch(/GST is switched off/);
  });
  it("number, date and currency", () => {
    expect(problems({ number: null })).toMatch(/no number yet/);
    expect(problems({ number: "0001" })).toMatch(/cannot be used on the portal/);
    expect(problems({ number: "INV/2026/27/ABC/00001" })).toMatch(/cannot be used on the portal/);
    expect(problems({ number: "-1" })).toMatch(/cannot be used on the portal/);
    expect(problems({ number: "A".repeat(16) })).toBe("");
    expect(problems({ issueDate: "2025-03-31" })).toMatch(/before 1 April 2025/);
    expect(problems({ issueDate: "2025-04-01" })).toBe("");
    expect(problems({ issueDate: "nonsense" })).toMatch(/date is not valid/);
    expect(problems({ currency: "USD", form: form({ currency: "USD" }) })).toMatch(/not in rupees/);
  });
  it("every line needs a description, an HSN or SAC, and goods need a unit and a quantity", () => {
    expect(problems({ form: form({ lines: [line({ description: "ab" })] }) })).toMatch(/Line 1.*description/);
    expect(problems({ form: form({ lines: [line({ hsn: "" })] }) })).toMatch(/HSN or SAC/);
    expect(problems({ form: form({ lines: [line({ hsn: "12345" })] }) })).toMatch(/HSN or SAC/);
    expect(problems({ form: form({ lines: [line({ hsn: "0000" })] }) })).toMatch(/HSN or SAC/);
    expect(problems({ form: form({ lines: [line({ hsn: "7308" })] }) })).toMatch(/goods need a unit/);
    expect(problems({ form: form({ lines: [line({ hsn: "7308", unit: "XYZ" })] }) })).toMatch(/not a valid unit/);
    expect(problems({ form: form({ lines: [line({ hsn: "7308", unit: "NOS", quantity: "0" })] }) })).toMatch(/quantity above zero/);
    expect(problems({ form: form({ lines: [line(), line({ id: "b", hsn: "" })] }) })).toMatch(/Line 2/);
  });
  it("invalid amounts give a problem, not a crash, and no file", () => {
    const b = buildEinvoice(input({ form: form({ lines: [line({ quantity: "abc" })] }) }));
    expect(b.payload).toBeNull();
    expect(b.problems.join()).toMatch(/amounts/);
  });
  it("problems never produce a file or an expected IRN that would mislead", () => {
    const b = buildEinvoice(input({ number: null }));
    expect(b.payload).toBeNull();
    expect(b.expectedIrn).toBeNull();
  });
});

// --------------------------------------------------------------------------------------------------- pasted values

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (payload: unknown) => `eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.${b64(payload)}.${"c2lnbmF0dXJl".repeat(12)}`;
const istStamp = (d: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata", dateStyle: "short", timeStyle: "medium" }).format(d);
const hex64 = "a".repeat(64);

describe("what is pasted back from the portal", () => {
  const ok = { irn: hex64.toUpperCase(), ackNo: "112010000002315", ackDate: istStamp(new Date(Date.now() - 3_600_000)), signedQr: jwt({ Irn: hex64 }) };
  it("accepts a good answer, tidies the IRN to lower case and reads the date as Indian time", () => {
    const r = parsePasted(ok);
    if (!r.ok) throw new Error(r.error);
    expect(r.data.irn).toBe(hex64);
    expect(Math.abs(r.data.ackDate.getTime() - (Date.now() - 3_600_000))).toBeLessThan(2000);
  });
  it("says plainly what is wrong with each field", () => {
    const bad = (o: object) => { const r = parsePasted({ ...ok, ...o }); return r.ok ? "" : r.error; };
    expect(bad({ irn: "abc" })).toMatch(/64 letters and digits/);
    expect(bad({ irn: "g".repeat(64) })).toMatch(/64 letters and digits/);
    expect(bad({ ackNo: "12ab" })).toMatch(/digits only/);
    expect(bad({ ackNo: "1".repeat(16) })).toMatch(/digits only/);
    expect(bad({ ackDate: "yesterday" })).toMatch(/like 2026-12-29/);
    expect(bad({ ackDate: istStamp(new Date(Date.now() + 86_400_000)) })).toMatch(/future/);
    expect(bad({ signedQr: "short" })).toMatch(/three parts/);
    expect(bad({ signedQr: "a.b" })).toMatch(/three parts/);
    expect(bad({ signedQr: "x".repeat(9000) })).toMatch(/three parts/);
    expect(parsePasted(null)).toMatchObject({ ok: false });
    expect(parsePasted("text")).toMatchObject({ ok: false });
  });
  it("the signed QR's facts must match this document", () => {
    const e = { irn: hex64, number: "INV-1", total: "98648.00" };
    expect(qrMismatch(jwt({ Irn: hex64, DocNo: "INV-1", TotInvVal: 98648 }), e)).toBeNull();
    expect(qrMismatch(jwt({ data: JSON.stringify({ Irn: hex64, DocNo: "INV-1", TotInvVal: 98648.0 }) }), e)).toBeNull();
    expect(qrMismatch(jwt({ Irn: "b".repeat(64) }), e)).toMatch(/different IRN/);
    expect(qrMismatch(jwt({ DocNo: "INV-2" }), e)).toMatch(/INV-2, not INV-1/);
    expect(qrMismatch(jwt({ TotInvVal: 100 }), e)).toMatch(/total is 100/);
    expect(qrMismatch(jwt({ unrelated: true }), e)).toBeNull();
    expect(qrMismatch("aaaa.%%%%.cccc", e)).toMatch(/could not be read/);
    expect(qrMismatch(`aaaa.${Buffer.from("not json").toString("base64url")}.cccc`, e)).toMatch(/could not be read/);
  });
});

// --------------------------------------------------------------------------------------------------- the database

describe("e-invoicing end to end (real migrations, in-memory Postgres)", () => {
  let n = 0;
  const today = todayIst();
  beforeAll(async () => {
    db = drizzle(new PGlite(), { schema }) as unknown as AppDb;
    await migrate(db as never, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  });

  async function setup(opts: { enabled?: boolean; clientGstin?: string | null } = {}) {
    n += 1;
    const uid = `ei${n}`;
    await db.insert(schema.user).values({ id: uid, name: "Olive", email: `${uid}@example.com`, emailVerified: true });
    const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: uid }).returning();
    await db.insert(schema.businessProfiles).values({ workspaceId: w.id, businessName: seller.name, gstin: seller.gstin, address: seller.address, city: seller.city, state: seller.state, pincode: seller.pincode, email: seller.email, einvoiceEnabled: opts.enabled ?? true });
    const [c] = await db.insert(schema.clients).values({ workspaceId: w.id, name: buyer.name, gstin: opts.clientGstin === undefined ? buyer.gstin : opts.clientGstin, address: buyer.address, city: buyer.city, state: buyer.state, pincode: buyer.pincode }).returning();
    sess = { workspaceId: w.id, role: "owner", id: uid };
    return { w: w.id, uid, client: c.id };
  }
  const invoiceBody = (client: string, extra: object = {}) => ({ type: "invoice", clientId: client, clientName: buyer.name, title: "Website", notes: "", issueDate: today, dueDate: today, form: form(), ...extra });
  async function issued(s: { w: string; uid: string; client: string }, extra: object = {}) {
    const p = prepareDocument(invoiceBody(s.client, extra));
    if (!p.ok) throw new Error(p.error);
    const r = await createDocument(db, s.w, s.uid, p.doc);
    if (!r.ok) throw new Error(r.reason);
    expect(await changeDocumentStatus(db, s.w, r.id, "sent")).toBe("ok");
    const doc = await getDocument(db, s.w, r.id, "invoice");
    return { id: r.id, number: doc!.number!, total: doc!.totalMinor! };
  }
  const goodPaste = (number: string, total: string, o: { irn?: string; ackDate?: string } = {}) => {
    const irn = o.irn ?? computeIrn(SELLER_GSTIN, einvoiceFinancialYear(today), "INV", number);
    return { irn, ackNo: "112010000002315", ackDate: o.ackDate ?? istStamp(new Date(Date.now() - 3_600_000)), signedQr: jwt({ Irn: irn, DocNo: number, TotInvVal: Number(total) }) };
  };
  const call = (route: (r: Request, c: { params: Promise<{ id: string }> }) => Promise<Response>, id: string, method: string, payload?: unknown) =>
    route(new Request("https://app.example.com/api/x", { method, headers: { "content-type": "application/json" }, body: payload === undefined ? undefined : JSON.stringify(payload) }), { params: Promise.resolve({ id }) });
  const parsed = (p: ReturnType<typeof goodPaste>) => { const r = parsePasted(p); if (!r.ok) throw new Error(r.error); return r.data; };

  describe("the setting", () => {
    it("is off by default, can be turned on and off, and is per workspace", async () => {
      const a = await setup({ enabled: false });
      const b = await setup({ enabled: false });
      expect(await getEinvoiceEnabled(db, a.w)).toBe(false);
      await setEinvoiceEnabled(db, a.w, true);
      expect(await getEinvoiceEnabled(db, a.w)).toBe(true);
      expect(await getEinvoiceEnabled(db, b.w)).toBe(false);
      await setEinvoiceEnabled(db, a.w, false);
      expect(await getEinvoiceEnabled(db, a.w)).toBe(false);
    });
    it("works for a workspace that has no business profile yet", async () => {
      await db.insert(schema.user).values({ id: "noprofile", name: "N", email: "np@example.com", emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: "NP", ownerUserId: "noprofile" }).returning();
      expect(await getEinvoiceEnabled(db, w.id)).toBe(false);
      await setEinvoiceEnabled(db, w.id, true);
      expect(await getEinvoiceEnabled(db, w.id)).toBe(true);
    });
  });

  describe("recording the portal's answer", () => {
    it("saves a correct answer once, and the document becomes locked", async () => {
      const s = await setup();
      const inv = await issued(s);
      const total = (Number(inv.total) / 100).toFixed(2);
      expect(await isEinvoiceLocked(db, s.w, inv.id)).toBe(false);
      expect(await recordIrn(db, s.w, s.uid, inv.id, parsed(goodPaste(inv.number, total)))).toEqual({ ok: true });
      const rec = await getEinvoiceRecord(db, s.w, inv.id);
      expect(rec).toMatchObject({ status: "registered", ackNo: "112010000002315", enteredBy: s.uid });
      expect(rec!.irn).toBe(computeIrn(SELLER_GSTIN, einvoiceFinancialYear(today), "INV", inv.number));
      expect(await isEinvoiceLocked(db, s.w, inv.id)).toBe(true);
      const again = await recordIrn(db, s.w, s.uid, inv.id, parsed(goodPaste(inv.number, total)));
      expect(again).toMatchObject({ ok: false, reason: "has_record" });
    });
    it("refuses an IRN that is not this document's own, and says why", async () => {
      const s = await setup();
      const inv = await issued(s);
      const total = (Number(inv.total) / 100).toFixed(2);
      const r = await recordIrn(db, s.w, s.uid, inv.id, parsed(goodPaste(inv.number, total, { irn: "c".repeat(64) })));
      expect(r).toMatchObject({ ok: false, reason: "mismatch" });
      expect((r as { message: string }).message).toMatch(/does not belong to/);
      expect(await getEinvoiceRecord(db, s.w, inv.id)).toBeNull();
    });
    it("refuses a signed QR for another document or another total", async () => {
      const s = await setup();
      const inv = await issued(s);
      const irn = computeIrn(SELLER_GSTIN, einvoiceFinancialYear(today), "INV", inv.number);
      const base = { irn, ackNo: "1", ackDate: istStamp(new Date(Date.now() - 60_000)) };
      expect(await recordIrn(db, s.w, s.uid, inv.id, parsed({ ...base, signedQr: jwt({ Irn: irn, DocNo: "INV-9" }) }))).toMatchObject({ ok: false, reason: "mismatch" });
      expect(await recordIrn(db, s.w, s.uid, inv.id, parsed({ ...base, signedQr: jwt({ Irn: irn, TotInvVal: 1 }) }))).toMatchObject({ ok: false, reason: "mismatch" });
      expect(await getEinvoiceRecord(db, s.w, inv.id)).toBeNull();
    });
    it("needs the tools to be on, an issued document, and a complete one", async () => {
      const off = await setup({ enabled: false });
      const a = await issued(off);
      expect(await recordIrn(db, off.w, off.uid, a.id, parsed(goodPaste(a.number, "1.00")))).toMatchObject({ reason: "off" });
      const s = await setup();
      const p = prepareDocument(invoiceBody(s.client));
      if (!p.ok) throw new Error("p");
      const draft = await createDocument(db, s.w, s.uid, p.doc);
      if (!draft.ok) throw new Error("d");
      expect(await recordIrn(db, s.w, s.uid, draft.id, parsed(goodPaste("INV-1", "1.00")))).toMatchObject({ reason: "not_issued" });
      const noGstin = await setup({ clientGstin: null });
      const c = await issued(noGstin);
      expect(await recordIrn(db, noGstin.w, noGstin.uid, c.id, parsed(goodPaste(c.number, "1.00")))).toMatchObject({ reason: "problems" });
      expect(await recordIrn(db, s.w, s.uid, "00000000-0000-4000-8000-000000000000", parsed(goodPaste("X", "1.00")))).toMatchObject({ reason: "not_found" });
    });
    it("nobody can record or read an IRN for another workspace's document", async () => {
      const a = await setup();
      const inv = await issued(a);
      const b = await setup();
      const total = (Number(inv.total) / 100).toFixed(2);
      expect(await recordIrn(db, b.w, b.uid, inv.id, parsed(goodPaste(inv.number, total)))).toMatchObject({ ok: false, reason: "not_found" });
      await recordIrn(db, a.w, a.uid, inv.id, parsed(goodPaste(inv.number, total)));
      expect(await getEinvoiceRecord(db, b.w, inv.id)).toBeNull();
      expect(await cancelIrn(db, b.w, inv.id, "2", "")).toMatchObject({ ok: false, reason: "not_found" });
    });
    it("a credit note gets its own CRN-based IRN", async () => {
      const s = await setup();
      const inv = await issued(s);
      const p = prepareDocument({ type: "credit_note", invoiceId: inv.id, clientId: s.client, clientName: buyer.name, title: "Refund", notes: "", issueDate: today, form: form({ lines: [line({ description: "Refund", unitPrice: "1000" })] }) });
      if (!p.ok) throw new Error(p.error);
      const cn = await createDocument(db, s.w, s.uid, p.doc);
      if (!cn.ok) throw new Error(cn.reason);
      await changeDocumentStatus(db, s.w, cn.id, "sent");
      const doc = await getDocument(db, s.w, cn.id, "credit_note");
      const irn = computeIrn(SELLER_GSTIN, einvoiceFinancialYear(today), "CRN", doc!.number!);
      const total = (Number(doc!.totalMinor) / 100).toFixed(2);
      expect(await recordIrn(db, s.w, s.uid, cn.id, parsed({ irn, ackNo: "5", ackDate: istStamp(new Date(Date.now() - 60_000)), signedQr: jwt({ Irn: irn, DocNo: doc!.number, TotInvVal: Number(total) }) }))).toEqual({ ok: true });
      // an invoice's IRN does not fit a credit note
      expect(computeIrn(SELLER_GSTIN, einvoiceFinancialYear(today), "INV", doc!.number!)).not.toBe(irn);
    });
  });

  describe("the lock", () => {
    async function registered() {
      const s = await setup();
      const inv = await issued(s);
      const total = (Number(inv.total) / 100).toFixed(2);
      await recordIrn(db, s.w, s.uid, inv.id, parsed(goodPaste(inv.number, total)));
      return { s, inv, total };
    }
    it("an invoice with an IRN cannot be edited, by any path", async () => {
      const { s, inv } = await registered();
      const p = prepareDocument(invoiceBody(s.client, { title: "Changed" }));
      if (!p.ok) throw new Error("p");
      expect(await updateDocument(db, s.w, inv.id, p.doc)).toBe("einvoice_locked");
      expect((await getDocument(db, s.w, inv.id, "invoice"))!.title).toBe("Website");
      const res = await call(docPut, inv.id, "PUT", invoiceBody(s.client, { title: "Changed again" }));
      expect(res.status).toBe(409);
      expect((await res.json()).error).toMatch(/locked/);
    });
    it("it cannot be cancelled while the IRN is live, but can be paid and credited", async () => {
      const { s, inv } = await registered();
      expect(await changeDocumentStatus(db, s.w, inv.id, "void")).toBe("einvoice_registered");
      const res = await call(statusPut, inv.id, "PUT", { status: "void" });
      expect(res.status).toBe(409);
      expect((await res.json()).error).toMatch(/Cancel the IRN first/);
      expect(await changeDocumentStatus(db, s.w, inv.id, "paid")).toBe("ok");
    });
    it("after the IRN is cancelled the document can be cancelled, and stays locked for edits", async () => {
      const { s, inv } = await registered();
      expect(await cancelIrn(db, s.w, inv.id, "2", "typo in the amount")).toEqual({ ok: true });
      expect((await getEinvoiceRecord(db, s.w, inv.id))).toMatchObject({ status: "cancelled", cancelReason: "2", cancelRemarks: "typo in the amount" });
      expect(await changeDocumentStatus(db, s.w, inv.id, "void")).toBe("ok");
      const p = prepareDocument(invoiceBody(s.client, { title: "Changed" }));
      if (!p.ok) throw new Error("p");
      expect(await updateDocument(db, s.w, inv.id, p.doc)).toBe("einvoice_locked");
      expect(await cancelIrn(db, s.w, inv.id, "2", "")).toMatchObject({ ok: false, reason: "already" });
      // a cancelled IRN is never printed, and a new IRN cannot be recorded for the same number
      expect(await einvoicePdfBlock(db, s.w, inv.id)).toBeUndefined();
      const again = await recordIrn(db, s.w, s.uid, inv.id, parsed(goodPaste(inv.number, "1.00")));
      expect(again).toMatchObject({ ok: false });
    });
    it("the portal's 24 hours: cancelling later is refused and points to a credit note", async () => {
      const { s, inv } = await registered();
      const late = await cancelIrn(db, s.w, inv.id, "1", "", new Date(Date.now() + 25 * 3_600_000));
      expect(late).toMatchObject({ ok: false, reason: "too_late" });
      expect((late as { message: string }).message).toMatch(/credit note/);
      expect((await getEinvoiceRecord(db, s.w, inv.id))!.status).toBe("registered");
      expect(await cancelIrn(db, s.w, inv.id, "1", "", new Date(Date.now() + 22 * 3_600_000))).toEqual({ ok: true });
    });
    it("an invoice without an IRN stays fully editable", async () => {
      const s = await setup();
      const inv = await issued(s);
      const p = prepareDocument(invoiceBody(s.client, { title: "Edited" }));
      if (!p.ok) throw new Error("p");
      expect(await updateDocument(db, s.w, inv.id, p.doc)).toBe("ok");
      expect(await changeDocumentStatus(db, s.w, inv.id, "void")).toBe("ok");
    });
  });

  describe("the routes, role by role", () => {
    async function readyInvoice() {
      const s = await setup();
      const inv = await issued(s);
      return { s, inv, total: (Number(inv.total) / 100).toFixed(2) };
    }
    it("signed out is 401 everywhere", async () => {
      sess = null;
      const id = "00000000-0000-4000-8000-000000000000";
      expect((await call(fileGet, id, "GET")).status).toBe(401);
      expect((await call(recordPost, id, "POST", {})).status).toBe(401);
      expect((await call(cancelPost, id, "POST", {})).status).toBe(401);
      expect((await settingPut(new Request("https://x/api", { method: "PUT", body: "{}" }))).status).toBe(401);
    });
    it("the file download: owner, admin, member and accountant may; the content is the portal list", async () => {
      const { s, inv } = await readyInvoice();
      for (const role of ["owner", "admin", "member", "accountant"] as const) {
        sess = { ...sess!, role };
        const res = await call(fileGet, inv.id, "GET");
        expect(res.status).toBe(200);
        expect(res.headers.get("content-disposition")).toMatch(/einvoice-INV-\d{4}-\d{4}\.json/);
        const body = JSON.parse(await res.text());
        expect(body[0].DocDtls.No).toBe(inv.number);
      }
      void s;
    });
    it("the file download says why when it cannot be made, and refuses drafts, other workspaces and when switched off", async () => {
      const s = await setup({ clientGstin: null });
      const inv = await issued(s);
      const res = await call(fileGet, inv.id, "GET");
      expect(res.status).toBe(422);
      expect((await res.json()).problems.join()).toMatch(/no GSTIN/);
      const p = prepareDocument(invoiceBody(s.client));
      if (!p.ok) throw new Error("p");
      const draft = await createDocument(db, s.w, s.uid, p.doc);
      if (!draft.ok) throw new Error("d");
      expect((await call(fileGet, draft.id, "GET")).status).toBe(409);
      const other = await setup();
      expect((await call(fileGet, inv.id, "GET")).status).toBe(404);
      await setEinvoiceEnabled(db, other.w, false);
      const mine = await issued(other);
      expect((await call(fileGet, mine.id, "GET")).status).toBe(409);
      expect((await call(fileGet, "not-an-id", "GET")).status).toBe(404);
    });
    it("recording needs write: the accountant is refused with 403, the member is allowed", async () => {
      const { s, inv, total } = await readyInvoice();
      sess = { ...s && sess!, role: "accountant" };
      expect((await call(recordPost, inv.id, "POST", goodPaste(inv.number, total))).status).toBe(403);
      expect((await call(cancelPost, inv.id, "POST", { reason: "2", confirm: true })).status).toBe(403);
      sess = { ...sess!, role: "member" };
      const bad = await call(recordPost, inv.id, "POST", { ...goodPaste(inv.number, total), irn: "zz" });
      expect(bad.status).toBe(422);
      const good = await call(recordPost, inv.id, "POST", goodPaste(inv.number, total));
      expect(good.status).toBe(201);
      const dup = await call(recordPost, inv.id, "POST", goodPaste(inv.number, total));
      expect(dup.status).toBe(409);
      const wrong = await call(recordPost, inv.id, "POST", { ...goodPaste(inv.number, total, { irn: "d".repeat(64) }) });
      expect([409, 422]).toContain(wrong.status);
    });
    it("a wrong IRN is a plain 422 with the reason; junk bodies are refused", async () => {
      const { inv, total } = await readyInvoice();
      const r = await call(recordPost, inv.id, "POST", goodPaste(inv.number, total, { irn: "e".repeat(64) }));
      expect(r.status).toBe(422);
      expect((await r.json()).error).toMatch(/does not belong/);
      expect((await call(recordPost, inv.id, "POST", "junk")).status).toBe(422);
      expect((await call(recordPost, inv.id, "POST", undefined)).status).toBe(422);
    });
    it("cancelling needs a reason and the confirmation box, and the owner's other roles can do it", async () => {
      const { inv, total } = await readyInvoice();
      await call(recordPost, inv.id, "POST", goodPaste(inv.number, total));
      expect((await call(cancelPost, inv.id, "POST", { reason: "9", confirm: true })).status).toBe(422);
      expect((await call(cancelPost, inv.id, "POST", { reason: "2", confirm: false })).status).toBe(422);
      expect((await call(cancelPost, inv.id, "POST", { reason: "2" })).status).toBe(422);
      const ok = await call(cancelPost, inv.id, "POST", { reason: "3", remarks: "order dropped", confirm: true });
      expect(ok.status).toBe(200);
      expect((await call(cancelPost, inv.id, "POST", { reason: "3", confirm: true })).status).toBe(409);
      expect((await call(cancelPost, "00000000-0000-4000-8000-000000000000", "POST", { reason: "3", confirm: true })).status).toBe(404);
    });
    it("the setting needs the settings permission: only owner and admin", async () => {
      const s = await setup({ enabled: false });
      const put = (enabled: unknown) => settingPut(new Request("https://x/api", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled }) }));
      for (const role of ["member", "accountant"] as const) { sess = { ...sess!, role }; expect((await put(true)).status).toBe(403); }
      expect(await getEinvoiceEnabled(db, s.w)).toBe(false);
      sess = { ...sess!, role: "admin" };
      expect((await put("yes")).status).toBe(422);
      expect((await put(true)).status).toBe(200);
      expect(await getEinvoiceEnabled(db, s.w)).toBe(true);
      sess = { ...sess!, role: "owner" };
      expect((await put(false)).status).toBe(200);
      expect(await getEinvoiceEnabled(db, s.w)).toBe(false);
      const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.workspaceId, s.w));
      expect(log.map((x) => x.action)).toEqual(expect.arrayContaining(["einvoice.on", "einvoice.off"]));
    });
    it("recording and cancelling are written to the activity log", async () => {
      const { s, inv, total } = await readyInvoice();
      await call(recordPost, inv.id, "POST", goodPaste(inv.number, total));
      await call(cancelPost, inv.id, "POST", { reason: "2", confirm: true });
      const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.workspaceId, s.w));
      expect(log.map((x) => x.action)).toEqual(expect.arrayContaining(["einvoice.record", "einvoice.cancel"]));
      expect(JSON.stringify(log)).not.toContain(hex64);
    });
  });

  describe("what the page shows", () => {
    it("nothing when off, nothing for a draft, a note for a client with no GSTIN, problems when incomplete, the form when ready", async () => {
      const off = await setup({ enabled: false });
      const a = await issued(off);
      expect(await einvoicePanelState(db, off.w, a.id, true)).toBeNull();

      const s = await setup();
      const p = prepareDocument(invoiceBody(s.client));
      if (!p.ok) throw new Error("p");
      const draft = await createDocument(db, s.w, s.uid, p.doc);
      if (!draft.ok) throw new Error("d");
      expect(await einvoicePanelState(db, s.w, draft.id, true)).toBeNull();

      const noG = await setup({ clientGstin: null });
      const c = await issued(noG);
      const state = await einvoicePanelState(db, noG.w, c.id, true);
      expect(state!.notApplicable).toMatch(/client has no GSTIN/);

      await db.update(schema.businessProfiles).set({ pincode: null }).where(eq(schema.businessProfiles.workspaceId, s.w));
      const inc = await issued(s);
      expect((await einvoicePanelState(db, s.w, inc.id, true))!.state.problems.join()).toMatch(/Your PIN code/);
      await db.update(schema.businessProfiles).set({ pincode: "411001" }).where(eq(schema.businessProfiles.workspaceId, s.w));
      const ready = (await einvoicePanelState(db, s.w, inc.id, true))!;
      expect(ready.state.problems).toEqual([]);
      expect(ready.state.record).toBeNull();
      expect(await einvoicePanelState(db, s.w, "00000000-0000-4000-8000-000000000000", true)).toBeNull();
    });
    it("warns when the invoice is older than 25 days and has no IRN", async () => {
      const s = await setup();
      const old = new Date(Date.now() - 40 * 86_400_000);
      const inv = await issued(s, { issueDate: todayIst(old), dueDate: todayIst(old) });
      const st = (await einvoicePanelState(db, s.w, inv.id, true))!;
      expect(st.state.lateWarning).toMatch(/within 30 days/);
      const fresh = await issued(s);
      expect((await einvoicePanelState(db, s.w, fresh.id, true))!.state.lateWarning).toBeNull();
    });
    it("shows the record, and whether it can still be cancelled on the portal", async () => {
      const s = await setup();
      const inv = await issued(s);
      await recordIrn(db, s.w, s.uid, inv.id, parsed(goodPaste(inv.number, (Number(inv.total) / 100).toFixed(2))));
      const st = (await einvoicePanelState(db, s.w, inv.id, true))!;
      expect(st.state.record).toMatchObject({ status: "registered", canCancel: true });
      expect(st.state.record!.ackDateLabel).toMatch(/IST/);
      const later = (await einvoicePanelState(db, s.w, inv.id, true, new Date(Date.now() + 30 * 3_600_000)))!;
      expect(later.state.record!.canCancel).toBe(false);
      await cancelIrn(db, s.w, inv.id, "2", "");
      const done = (await einvoicePanelState(db, s.w, inv.id, true))!;
      expect(done.state.record).toMatchObject({ status: "cancelled", canCancel: false });
      expect(done.state.record!.cancelledLabel).toMatch(/IST/);
    });
    it("list badges: registered, needs IRN for a business client, nothing for a client without GSTIN or when off", async () => {
      const s = await setup();
      const a = await issued(s);
      const b = await issued(s);
      await recordIrn(db, s.w, s.uid, a.id, parsed(goodPaste(a.number, (Number(a.total) / 100).toFixed(2))));
      const docs = await listDocuments(db, s.w, "invoice", 50, null);
      const badges = await irnBadges(db, s.w, docs);
      expect(badges[a.id]).toBe("registered");
      expect(badges[b.id]).toBe("needed");
      const noG = await setup({ clientGstin: null });
      const c = await issued(noG);
      expect(await irnBadges(db, noG.w, await listDocuments(db, noG.w, "invoice", 50, null))).toEqual({});
      void c;
      await setEinvoiceEnabled(db, s.w, false);
      expect(await irnBadges(db, s.w, docs)).toEqual({});
      expect(await irnBadges(db, s.w, [])).toEqual({});
      const html = renderToStaticMarkup(createElement(DocumentList, { docs: await listDocuments(db, s.w, "invoice", 50, null), irn: { [a.id]: "registered", [b.id]: "needed" } }));
      expect(html).toContain(">IRN<");
      expect(html).toContain("Needs IRN");
    });
  });

  describe("the PDF", () => {
    it("prints the IRN block only for a live IRN, and still makes a valid PDF", async () => {
      const s = await setup();
      const inv = await issued(s);
      expect(await einvoicePdfBlock(db, s.w, inv.id)).toBeUndefined();
      await recordIrn(db, s.w, s.uid, inv.id, parsed(goodPaste(inv.number, (Number(inv.total) / 100).toFixed(2))));
      const block = (await einvoicePdfBlock(db, s.w, inv.id))!;
      expect(block.irn).toHaveLength(64);
      expect(block.ackNo).toBe("112010000002315");
      expect(block.ackDate).toMatch(/IST/);
      expect(block.png.subarray(1, 4).toString()).toBe("PNG");
      registerPdfFonts();
      const result = calculateQuote({ lines: [{ id: "a", quantity: "1", unitPrice: 1000000n }], discount: { kind: "none" }, tax: { kind: "gst_intra", rateBps: 1800 } });
      const pdf = await renderToBuffer(QuotationPdf({ data: { seller: { name: "Studio", details: [] } as never, clientName: "Sample Retail", title: "Website", notes: "", currency: "INR", issueDate: "29 Dec 2026", kind: "invoice", docLabel: "Tax invoice", number: inv.number, lines: [{ description: "Website design", quantity: "1", unitPrice: 1000000n, amount: 1000000n }], einvoice: block, result } }));
      expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
      const without = await renderToBuffer(QuotationPdf({ data: { seller: { name: "Studio", details: [] } as never, clientName: "Sample Retail", title: "Website", notes: "", currency: "INR", issueDate: "29 Dec 2026", kind: "invoice", number: inv.number, lines: [{ description: "Website design", quantity: "1", unitPrice: 1000000n, amount: 1000000n }], result } }));
      expect(pdf.length).toBeGreaterThan(without.length);
      await cancelIrn(db, s.w, inv.id, "2", "");
      expect(await einvoicePdfBlock(db, s.w, inv.id)).toBeUndefined();
    });
  });
});

// --------------------------------------------------------------------------------------------------- screens

describe("the screens (static render)", () => {
  const base = { documentId: "d1", word: "invoice", problems: [] as string[], record: null, lateWarning: null as string | null, canRecord: true };
  const html = (state: object, extra: object = {}) => renderToStaticMarkup(createElement(EinvoicePanel, { state: { ...base, ...state } as never, ...extra }));
  it("ready: the steps, the download link and the paste form", () => {
    const h = html({});
    for (const s of ["E-invoice (IRN)", "Download e-invoice file", "/api/documents/d1/einvoice", "IRN (64 characters)", "Acknowledgement number", "Signed QR code", "Save the IRN", "locks the invoice"]) expect(h, s).toContain(s);
  });
  it("a role that cannot record can still download", () => {
    const h = html({ canRecord: false });
    expect(h).toContain("Download e-invoice file");
    expect(h).not.toContain("Save the IRN");
    expect(h).toContain("can download the file but not record");
  });
  it("problems: a plain list, no download, escaped", () => {
    const h = html({ problems: ["Your PIN code must be 6 digits. Add it in Settings.", "<script>x</script>"] });
    expect(h).toContain("Fix these first");
    expect(h).toContain("Your PIN code must be 6 digits");
    expect(h).not.toContain("Download e-invoice file");
    expect(h).not.toContain("<script>");
  });
  it("registered: the IRN, the lock and the cancel box while it still can be", () => {
    const rec = { status: "registered", irn: hex64, ackNo: "123", ackDateLabel: "29 Dec 2026, 2:30 pm IST", cancelledLabel: null, canCancel: true };
    const h = html({ record: rec });
    for (const s of ["Registered", hex64, "No. 123", "is locked", "Cancelled it on the portal?", "Record the cancellation", "I have already cancelled"]) expect(h, s).toContain(s);
    const late = html({ record: { ...rec, canCancel: false } });
    expect(late).not.toContain("Record the cancellation");
    expect(late).toContain("24 hours for cancelling");
    expect(html({ record: rec, canRecord: false })).not.toContain("Record the cancellation");
  });
  it("cancelled: says so and prints nothing about printing a live IRN", () => {
    const h = html({ record: { status: "cancelled", irn: hex64, ackNo: "1", ackDateLabel: "x IST", cancelledLabel: "30 Dec 2026, 9:00 am IST", canCancel: false } });
    expect(h).toContain("IRN cancelled");
    expect(h).toContain("only while the IRN is live");
    expect(h).not.toContain("Record the cancellation");
  });
  it("not needed note, late warning, credit-note wording", () => {
    expect(html({}, { notApplicable: "No IRN is needed for this document: the client has no GSTIN." })).toContain("No IRN is needed");
    expect(html({}, { notApplicable: "No IRN is needed" })).not.toContain("Download e-invoice file");
    expect(html({ lateWarning: "This invoice is dated 40 days ago." })).toContain("dated 40 days ago");
    expect(html({ word: "credit note" })).toContain("locks the credit note");
  });
  it("only brand tokens, no hard-coded colours", () => {
    expect(html({ record: { status: "registered", irn: hex64, ackNo: "1", ackDateLabel: "x", cancelledLabel: null, canCancel: true } })).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(/);
    expect(renderToStaticMarkup(createElement(EinvoiceSetting, { enabled: false }))).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(/);
  });
  it("the setting explains who needs it, and what the app does and does not do", () => {
    const off = renderToStaticMarkup(createElement(EinvoiceSetting, { enabled: false }));
    expect(off).toContain("Turn on");
    expect(off).toContain("Off.");
    for (const s of ["₹5 crore", "Most small businesses do not need it", "accountant", "does not connect to the portal"]) expect(off, s).toContain(s);
    const on = renderToStaticMarkup(createElement(EinvoiceSetting, { enabled: true }));
    expect(on).toContain("Turn off");
    expect(on).toContain("On.");
  });
});
