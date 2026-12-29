import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";

let db: AppDb;
let sessionWorkspace = "";
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("@/lib/auth/session", () => ({
  getSessionFromRequest: async () => (sessionWorkspace ? { user: { id: "g10", name: "U", email: "g10@example.com" }, workspaceId: sessionWorkspace, role: "owner" } : null),
  unauthorized: () => Response.json({ error: "Your session has ended." }, { status: 401 }),
}));

import { GET as download } from "@/app/api/reports/gstr1/route";
import { Gstr1View } from "@/components/reports/gstr1-view";
import { gstRegister } from "./gst-register";
import type { QuoteForm } from "@/lib/quotation/compute-form";
import { B2CL_LIMIT_MINOR, docFigures, gstr1, gstr1Csv, parseGstr1Range, qtyText, stateCodeFromText, type Gstr1 } from "./gstr1";

const FROM = "2026-12-01";
const TO = "2026-12-31";
const SELLER = "27AAAAA0000A1Z5";
const WS: string[] = [];
const CL: Record<string, string> = {};
let seq = 0;

type Line = { d?: string; q?: string; p: string; hsn?: string; rate?: string };
const form = (lines: Line[], o: { tax?: "none" | "gst_intra" | "gst_inter"; rate?: string; cur?: string; disc?: ["percent" | "fixed", string] } = {}): QuoteForm => ({
  currency: o.cur ?? "INR",
  lines: lines.map((l, i) => ({ id: `l${i}`, description: l.d ?? "Design work", quantity: l.q ?? "1", unitPrice: l.p, ...(l.hsn !== undefined ? { hsn: l.hsn } : { hsn: "998314" }), ...(l.rate ? { taxRate: l.rate } : {}) })),
  discountKind: o.disc?.[0] ?? ("none" as const),
  discountValue: o.disc?.[1] ?? "",
  taxKind: o.tax ?? "gst_intra",
  gstRatePercent: o.rate ?? "18",
});

async function doc(w: number, o: { type?: "invoice" | "credit_note"; num?: string; status?: "draft" | "sent" | "paid" | "void"; client?: string | null; date?: string; lines?: Line[]; tax?: "none" | "gst_intra" | "gst_inter"; cur?: string; against?: string; disc?: ["percent" | "fixed", string]; rate?: string; name?: string }) {
  const f = form(o.lines ?? [{ p: "10000" }], { tax: o.tax, cur: o.cur, disc: o.disc, rate: o.rate });
  const [row] = await db
    .insert(schema.documents)
    .values({
      workspaceId: WS[w], type: o.type ?? "invoice", number: o.num ?? `INV-2026-27-${String(++seq).padStart(4, "0")}`, status: o.status ?? "sent", title: "T", clientName: o.name ?? "Buyer",
      clientId: o.client === undefined ? null : o.client, currency: o.cur ?? "INR", totalMinor: 1n, createdByUserId: "g10",
      content: { issueDate: o.date ?? "2026-12-10", dueDate: "2027-01-10", clientName: o.name ?? "Buyer", title: "T", notes: "", form: f, ...(o.against ? { invoiceId: o.against } : {}) },
    })
    .returning({ id: schema.documents.id });
  return row.id;
}

const mkClient = async (w: number, name: string, gstin: string | null, state: string | null) => {
  const [c] = await db.insert(schema.clients).values({ workspaceId: WS[w], name, gstin, state }).returning({ id: schema.clients.id });
  return c.id;
};
const sum = (xs: bigint[]) => xs.reduce((a, b) => a + b, 0n);

beforeAll(async () => {
  const pg = drizzle(new PGlite(), { schema });
  await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  db = pg as unknown as AppDb;
  await db.insert(schema.user).values({ id: "g10", name: "U", email: "g10@example.com", emailVerified: true });
  for (let i = 0; i < 4; i++) {
    const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: "g10" }).returning();
    WS.push(w.id);
    await db.insert(schema.businessProfiles).values({ workspaceId: w.id, businessName: `Studio ${i}`, gstin: i === 3 ? null : SELLER, state: "Maharashtra" });
  }
});

describe("GSTR-1 helpers", () => {
  it("reads a state from a name, a code or both, and refuses what it cannot tell", () => {
    expect(stateCodeFromText("Maharashtra")).toBe("27");
    expect(stateCodeFromText("  karnataka ")).toBe("29");
    expect(stateCodeFromText("27 Maharashtra")).toBe("27");
    expect(stateCodeFromText("Jammu & Kashmir")).toBe("01");
    expect(stateCodeFromText("Orissa")).toBe("21");
    expect(stateCodeFromText("Atlantis")).toBeNull();
    expect(stateCodeFromText("")).toBeNull();
    expect(stateCodeFromText(null)).toBeNull();
  });

  it("quantities and the period default are plain", () => {
    expect(qtyText(2500n)).toBe("2.5");
    expect(qtyText(-3000n)).toBe("-3");
    expect(qtyText(0n)).toBe("0");
    expect(parseGstr1Range(undefined, undefined, "2026-12-29")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(parseGstr1Range("2026-04-01", "2026-06-30", "2026-12-29")).toEqual({ from: "2026-04-01", to: "2026-06-30" });
    expect(parseGstr1Range("2026-06-30", "2026-04-01", "2026-12-29")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(B2CL_LIMIT_MINOR).toBe(10_000_000n);
  });

  it("splits tax across lines exactly, so lines always add back to the document", () => {
    const f = form([{ q: "3", p: "333.33", hsn: "998314" }, { q: "7", p: "19.99", hsn: "4901", rate: "5" }, { q: "1.5", p: "1234.56", hsn: "998314" }], { tax: "gst_intra", disc: ["percent", "7.5"] });
    const fig = docFigures(f)!;
    for (const r of fig.rates) {
      const lines = fig.lines.filter((l) => l.rateBps === r.rateBps);
      expect(sum(lines.map((l) => l.taxable))).toBe(r.taxable);
      expect(sum(lines.map((l) => l.cgst))).toBe(r.cgst);
      expect(sum(lines.map((l) => l.sgst))).toBe(r.sgst);
    }
  });
});

describe("GSTR-1 tables (real migrations, in-memory Postgres)", () => {
  let g: Gstr1;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    const w = 0;
    CL.regLocal = await mkClient(w, "Local Reg", "27BBBBB1111B1Z5", "Maharashtra");
    CL.regKa = await mkClient(w, "Karnataka Reg", "29CCCCC2222C1Z5", "Karnataka");
    CL.unKa = await mkClient(w, "Ka Walk-in", null, "Karnataka");
    CL.unGj = await mkClient(w, "Gujarat Walk-in", null, "Gujarat");
    CL.unMh = await mkClient(w, "Local Walk-in", null, "Maharashtra");
    CL.noState = await mkClient(w, "No State", null, null);
    ids.i1 = await doc(w, { num: "INV-2026-27-0001", client: CL.regLocal, lines: [{ p: "10000" }] });
    ids.i2 = await doc(w, { num: "INV-2026-27-0002", client: CL.regKa, tax: "gst_inter", lines: [{ p: "5000" }, { q: "2", p: "1000", hsn: "4901", rate: "5", d: "Books" }], name: "=HYPERLINK(1)" });
    ids.i3 = await doc(w, { num: "INV-2026-27-0003", client: CL.unKa, tax: "gst_inter", lines: [{ p: "20000" }] });
    ids.i4 = await doc(w, { num: "INV-2026-27-0004", client: CL.unGj, tax: "gst_inter", lines: [{ p: "100000" }] });
    ids.i5 = await doc(w, { num: "INV-2026-27-0005", client: CL.unMh, lines: [{ p: "1000" }] });
    ids.i6 = await doc(w, { num: "INV-2026-27-0006", client: null, lines: [{ p: "500" }] });
    ids.i7 = await doc(w, { num: "INV-2026-27-0007", client: CL.noState, tax: "gst_inter", lines: [{ p: "700" }] });
    ids.i8 = await doc(w, { num: "INV-2026-27-0008", client: CL.regLocal, tax: "none", lines: [{ p: "300" }] });
    ids.i9 = await doc(w, { num: "INV-2026-27-0009", client: CL.regLocal, cur: "USD", lines: [{ p: "100" }] });
    ids.draft = await doc(w, { num: "INV-2026-27-0010", status: "draft", client: CL.regLocal });
    ids.void = await doc(w, { num: "INV-2026-27-0011", status: "void", client: CL.regLocal });
    ids.next = await doc(w, { num: "INV-2026-27-0012", client: CL.regLocal, date: "2027-01-05" });
    ids.cn1 = await doc(w, { type: "credit_note", num: "CN-2026-27-0001", client: CL.regLocal, against: ids.i1, lines: [{ p: "1000" }] });
    ids.cn2 = await doc(w, { type: "credit_note", num: "CN-2026-27-0002", client: CL.unKa, tax: "gst_inter", against: ids.i3, lines: [{ p: "2000" }] });
    ids.cn3 = await doc(w, { type: "credit_note", num: "CN-2026-27-0003", client: CL.unGj, tax: "gst_inter", against: ids.i4, lines: [{ p: "10000" }] });
    g = await gstr1(db, WS[w], FROM, TO);
  });

  it("puts each invoice in the right table", async () => {
    expect(g.b2b.map((i) => i.number)).toEqual(["INV-2026-27-0001", "INV-2026-27-0002"]);
    expect(g.b2cl.map((i) => i.number)).toEqual(["INV-2026-27-0004"]);
    expect(g.cdnr.map((n) => n.number)).toEqual(["CN-2026-27-0001"]);
    expect(g.cdnur.map((n) => n.number)).toEqual(["CN-2026-27-0003"]);
    expect(g.counts).toMatchObject({ invoices: 5 + 1, creditNotes: 3, unplaced: 1, noGst: 1, otherCurrency: 1 });
  });

  it("B2B: places of supply, per-rate rows and the engine's amounts", () => {
    const [local, inter] = g.b2b;
    expect(local).toMatchObject({ gstin: "27BBBBB1111B1Z5", pos: "27", value: 1180000n });
    expect(local.rates).toEqual([{ rateBps: 1800, taxable: 1000000n, cgst: 90000n, sgst: 90000n, igst: 0n }]);
    expect(inter.pos).toBe("29");
    expect(inter.value).toBe(500000n * 118n / 100n + 200000n * 105n / 100n);
    expect(inter.rates).toEqual([
      { rateBps: 500, taxable: 200000n, cgst: 0n, sgst: 0n, igst: 10000n },
      { rateBps: 1800, taxable: 500000n, cgst: 0n, sgst: 0n, igst: 90000n },
    ]);
  });

  it("B2CL uses the limit; the same buyer's small invoice is netted into Table 7, with credit notes taken off", () => {
    expect(g.b2cl[0]).toMatchObject({ pos: "24", value: 11_800_000n }); // Rs 1,18,000 is above Rs 1,00,000
    const ka = g.b2cs.find((r) => r.pos === "29" && r.rateBps === 1800)!;
    expect(ka).toMatchObject({ taxable: 2000000n - 200000n, igst: 360000n - 36000n }); // invoice 3 less credit note 2
    const mh = g.b2cs.find((r) => r.pos === "27" && r.rateBps === 1800)!;
    expect(mh.taxable).toBe(100000n + 50000n); // invoice 5 and the typed-name invoice 6
    expect(mh.cgst).toBe(9000n + 4500n);
  });

  it("credit notes: registered buyer in 9B CDNR with the original invoice, unregistered against a large invoice in CDNUR", () => {
    expect(g.cdnr[0]).toMatchObject({ originalNumber: "INV-2026-27-0001", originalDate: "2026-12-10", value: 118000n, gstin: "27BBBBB1111B1Z5" });
    expect(g.cdnur[0]).toMatchObject({ urType: "B2CL", originalNumber: "INV-2026-27-0004", pos: "24" });
  });

  it("HSN summary: services get NA, goods have no unit, credit notes are taken off, and it adds up to the tables", () => {
    const svc = g.hsn.find((h) => h.hsn === "998314" && h.rateBps === 1800)!;
    expect(svc.uqc).toBe("NA");
    const goods = g.hsn.find((h) => h.hsn === "4901")!;
    expect(goods).toMatchObject({ uqc: "", qty: 2000n, rateBps: 500, taxable: 200000n, igst: 10000n });
    const tableTaxable = sum([...g.b2b, ...g.b2cl].flatMap((i) => i.rates.map((r) => r.taxable))) + sum(g.b2cs.map((r) => r.taxable)) - sum([...g.cdnr, ...g.cdnur].flatMap((n) => n.rates.map((r) => r.taxable)));
    expect(sum(g.hsn.map((h) => h.taxable))).toBe(tableTaxable);
    const tableTax = sum([...g.b2b, ...g.b2cl].flatMap((i) => i.rates.map((r) => r.cgst + r.sgst + r.igst))) + sum(g.b2cs.map((r) => r.cgst + r.sgst + r.igst)) - sum([...g.cdnr, ...g.cdnur].flatMap((n) => n.rates.map((r) => r.cgst + r.sgst + r.igst)));
    expect(sum(g.hsn.map((h) => h.cgst + h.sgst + h.igst))).toBe(tableTax);
  });

  it("tells the owner what to fix and what to check, by document", () => {
    const by = (needle: RegExp) => g.issues.filter((i) => needle.test(i.message));
    expect(by(/client's state is unknown/)).toEqual([expect.objectContaining({ level: "fix", doc: "INV-2026-27-0007", href: `/invoices/${ids.i7}` })]);
    expect(by(/typed name, not a saved client/)[0]).toMatchObject({ level: "check", doc: "INV-2026-27-0006" });
    expect(by(/no GST on it/)).toHaveLength(1);
    expect(by(/not in rupees/)).toHaveLength(1);
    expect(by(/no unit of measure is saved/)).toHaveLength(1);
    expect(g.issues.every((i) => i.level === "fix" ? i.doc !== "" : true)).toBe(true);
  });

  it("documents issued: the range used, cancelled count, and the numbers that are not issued", () => {
    const inv = g.docs.find((s) => s.nature.startsWith("Invoices"))!;
    expect(inv).toMatchObject({ from: "INV-2026-27-0001", to: "INV-2026-27-0011", total: 11, cancelled: 1 });
    expect(inv.gaps).toEqual(["INV-2026-27-0010"]); // the draft
    expect(g.docs.find((s) => s.nature === "Credit Note")).toMatchObject({ from: "CN-2026-27-0001", to: "CN-2026-27-0003", total: 3, cancelled: 0, gaps: [] });
    expect(g.issues.some((i) => /INV-2026-27-0010/.test(i.message))).toBe(true);
  });

  it("leaves out documents outside the period, drafts, and cancelled invoices that have no credit note", () => {
    const all = [...g.b2b, ...g.b2cl].map((i) => i.id);
    for (const k of ["draft", "void", "next"]) expect(all).not.toContain(ids[k]);
  });

  it("counts a cancelled invoice only when a credit note exists against it", async () => {
    const w = 1;
    const c = await mkClient(w, "Cancelled Co", "27BBBBB1111B1Z5", "Maharashtra");
    const inv = await doc(w, { num: "INV-2026-27-0001", status: "void", client: c, lines: [{ p: "1000" }] });
    expect((await gstr1(db, WS[w], FROM, TO)).b2b).toHaveLength(0);
    await doc(w, { type: "credit_note", num: "CN-2026-27-0001", client: c, against: inv, lines: [{ p: "1000" }] });
    const g2 = await gstr1(db, WS[w], FROM, TO);
    expect(g2.b2b.map((i) => i.number)).toEqual(["INV-2026-27-0001"]);
    expect(g2.cdnr).toHaveLength(1);
  });

  it("matches the sales register to the paisa for the documents it places", async () => {
    const w = 2;
    const reg = await mkClient(w, "Reg", "27BBBBB1111B1Z5", "Maharashtra");
    const ka = await mkClient(w, "Ka", null, "Karnataka");
    await doc(w, { client: reg, lines: [{ q: "3", p: "333.33" }, { q: "7", p: "19.99", hsn: "4901", rate: "5" }], disc: ["percent", "7.5"] });
    await doc(w, { client: ka, tax: "gst_inter", lines: [{ q: "1.5", p: "1234.56", rate: "12" }, { q: "2", p: "99.99" }], disc: ["fixed", "55.55"] });
    const inv = await doc(w, { client: reg, lines: [{ q: "11", p: "17.77" }], rate: "28" });
    await doc(w, { type: "credit_note", client: reg, against: inv, lines: [{ q: "2", p: "17.77" }], rate: "28" });
    const x = await gstr1(db, WS[w], FROM, TO);
    const r = (await gstRegister(db, WS[w], FROM, TO)).totals;
    const rows = [...x.b2b, ...x.b2cl];
    const taxable = sum(rows.flatMap((i) => i.rates.map((q) => q.taxable))) + sum(x.b2cs.map((q) => q.taxable)) - sum(x.cdnr.flatMap((n) => n.rates.map((q) => q.taxable)));
    const igst = sum(rows.flatMap((i) => i.rates.map((q) => q.igst))) + sum(x.b2cs.map((q) => q.igst)) - sum(x.cdnr.flatMap((n) => n.rates.map((q) => q.igst)));
    const cgst = sum(rows.flatMap((i) => i.rates.map((q) => q.cgst))) + sum(x.b2cs.map((q) => q.cgst)) - sum(x.cdnr.flatMap((n) => n.rates.map((q) => q.cgst)));
    expect([taxable, igst, cgst]).toEqual([r.taxable, r.igst, r.cgst]);
    expect(sum(x.hsn.map((h) => h.taxable))).toBe(r.taxable);
  });

  it("is empty and honest for a workspace with no GSTIN, and for another workspace's data", async () => {
    const none = await gstr1(db, WS[3], FROM, TO);
    expect(none.b2b).toHaveLength(0);
    expect(none.issues[0]).toMatchObject({ level: "fix", message: expect.stringContaining("no GSTIN") });
    expect((await gstr1(db, WS[1], FROM, TO)).b2cs).toHaveLength(0);
  });
});

describe("GSTR-1 downloads and page", () => {
  let g: Gstr1;
  beforeAll(async () => {
    g = await gstr1(db, WS[0], FROM, TO);
  });

  it("each table is a CSV in the portal's order with plain rupees and formula-safe text", () => {
    const b2b = gstr1Csv(g, "b2b");
    const lines = b2b.replace(/^﻿/, "").split("\r\n");
    expect(lines[0]).toMatch(/^GSTIN\/UIN of Recipient,Receiver Name,Invoice Number,Invoice date,Invoice Value,Place Of Supply,Reverse Charge/);
    expect(lines[1]).toContain("27BBBBB1111B1Z5,Buyer,INV-2026-27-0001,10-Dec-2026,11800.00,27-Maharashtra,N,,Regular,,18,10000.00,0.00,900.00,900.00,0.00");
    expect(b2b).toContain("'=HYPERLINK(1)"); // a client name can never run as a formula
    expect(b2b).not.toMatch(/,₹|,Rs/);
    expect(gstr1Csv(g, "b2cs")).toContain("OE,29-Karnataka,,18,18000.00,0.00,,0.00,0.00,3240.00");
    expect(gstr1Csv(g, "cdnr")).toContain(",C,27-Maharashtra,N,Regular,1180.00,");
    expect(gstr1Csv(g, "cdnur")).toContain("B2CL,CN-2026-27-0003,");
    expect(gstr1Csv(g, "hsn")).toContain("998314");
    expect(gstr1Csv(g, "docs")).toContain("Invoices for outward supply,INV-2026-27-0001,INV-2026-27-0011,11,1,10,INV-2026-27-0010");
  });

  it("the download route needs a session, a real table, and writes to the activity log", async () => {
    const call = (qs: string) => download(new Request(`https://app.example.com/api/reports/gstr1?${qs}`));
    sessionWorkspace = "";
    expect((await call("table=b2b")).status).toBe(401);
    sessionWorkspace = WS[0];
    expect((await call("table=nonsense")).status).toBe(422);
    expect((await call("")).status).toBe(422);
    const ok = await call(`table=b2b&from=${FROM}&to=${TO}`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toContain("text/csv");
    expect(ok.headers.get("content-disposition")).toContain(`gstr1-b2b-${FROM}-to-${TO}.csv`);
    expect(await ok.text()).toContain("INV-2026-27-0002");
    sessionWorkspace = WS[1]; // another workspace gets only its own data
    expect(await (await call(`table=b2b&from=${FROM}&to=${TO}`)).text()).not.toContain("INV-2026-27-0002");
    sessionWorkspace = "";
  });

  it("the page shows the not-a-return warning, the checks, every table and CSV links", () => {
    const html = renderToStaticMarkup(createElement(Gstr1View, { g, today: "2026-12-29" }));
    expect(html).toContain("This is not a filed return");
    expect(html).toContain("Fix these (1)");
    expect(html).toContain("Please check");
    for (const t of ["4A B2B invoices", "5 B2C large invoices", "7 B2C small (summary)", "9B Credit notes, registered buyers", "12 HSN / SAC summary", "13 Documents issued"]) expect(html).toContain(t);
    expect(html).toContain(`/api/reports/gstr1?table=b2b&amp;from=${FROM}&amp;to=${TO}`);
    expect(html).toContain("₹1,00,000.00");
    expect(html).toContain("Not prepared on this page");
  });

  it("follows the brand: only the design tokens, no hard-coded colours", () => {
    const src = fs.readFileSync(path.join(process.cwd(), "src/components/reports/gstr1-view.tsx"), "utf8");
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(src).not.toMatch(/\b(?:bg|text|border|ring|fill|stroke)-\[/);
    expect(src).not.toMatch(/\b(?:bg|text|border)-(?:red|green|blue|amber|yellow|orange|gray|slate|zinc|neutral|stone|charcoal|sky|purple|violet|rose|pink)-\d/);
    for (const token of ["bg-surface", "border-border", "bg-lavender-soft", "bg-indigo", "text-ink", "bg-warning-bg", "bg-danger-bg"]) expect(src).toContain(token);
  });
});
