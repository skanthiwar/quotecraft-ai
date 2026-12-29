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
import { prepareDocument } from "@/lib/documents/prepare";
import { createDocument, setDocumentStatus } from "@/lib/documents/repo";
import { registerPdfFonts } from "@/lib/pdf/fonts";
import { QuotationPdf } from "@/lib/pdf/quotation-pdf";
import { calculateQuote } from "@/lib/money";
import { gstr1 } from "@/lib/reports/gstr1";
import { createOrRotateShare, findByToken } from "@/lib/share/repo";
import { loadPublicDocument } from "@/lib/share/public-document";
import { computeQuoteForm } from "./compute-form";
import { UNITS, isUnitCode } from "./units";

const base = { currency: "INR", discountKind: "none", discountValue: "", taxKind: "gst_intra", gstRatePercent: "18" } as const;
const line = (extra: object = {}) => ({ id: "a", description: "Rice", quantity: "5", unitPrice: "100", ...extra });

describe("unit of measure on a line", () => {
  it("offers exactly the GST unit codes, each once", () => {
    const codes = UNITS.map(([c]) => c);
    expect(codes).toHaveLength(43);
    expect(new Set(codes).size).toBe(43);
    for (const c of codes) expect(c).toMatch(/^[A-Z]{3}$/);
    for (const c of ["NOS", "KGS", "LTR", "MTR", "PCS", "OTH", "SET", "BOX"]) expect(isUnitCode(c)).toBe(true);
    for (const c of ["", "kgs", "HRS", "DAYS", "XXX", "NOS "]) expect(isUnitCode(c)).toBe(false);
  });

  it("is optional, accepts a listed unit, and explains a bad one", () => {
    expect(computeQuoteForm({ ...base, lines: [line()] }).ok).toBe(true);
    expect(computeQuoteForm({ ...base, lines: [line({ unit: "" })] }).ok).toBe(true);
    expect(computeQuoteForm({ ...base, lines: [line({ unit: "KGS" })] }).ok).toBe(true);
    const bad = computeQuoteForm({ ...base, lines: [line({ unit: "hours" })] });
    expect(!bad.ok && bad.errors.lines.a.unit).toMatch(/Choose a unit from the list/);
  });

  it("does not change any amount", () => {
    const a = computeQuoteForm({ ...base, lines: [line()] });
    const b = computeQuoteForm({ ...base, lines: [line({ unit: "KGS" })] });
    expect(a.ok && b.ok && a.result.total === b.result.total).toBe(true);
  });

  it("is saved with the document (the saving rules do not strip it)", () => {
    const p = prepareDocument({ type: "invoice", issueDate: "2026-12-01", dueDate: "2026-12-20", clientName: "Sample Retail", title: "Rice", notes: "", form: { ...base, lines: [line({ unit: "KGS", hsn: "1006" })] } });
    expect(p.ok && (p.doc.content as { form: { lines: { unit?: string }[] } }).form.lines[0].unit).toBe("KGS");
    const bad = prepareDocument({ type: "invoice", issueDate: "2026-12-01", dueDate: "2026-12-20", clientName: "Sample Retail", title: "Rice", notes: "", form: { ...base, lines: [line({ unit: "hours" })] } });
    expect(bad.ok).toBe(false);
  });

  it("is printed in the PDF without breaking it", async () => {
    registerPdfFonts();
    const result = calculateQuote({ lines: [{ id: "1", quantity: "2500.5", unitPrice: 10_000n }], discount: { kind: "none" }, tax: { kind: "gst_intra", rateBps: 500 } });
    const buf = await renderToBuffer(
      QuotationPdf({ data: { seller: { name: "Sample Studio", details: [] }, clientName: "Sample Retail", title: "Rice", notes: "", currency: "INR", issueDate: "1 Jan 2026", lines: [{ description: "Rice", hsn: "1006", unit: "KGS", quantity: "2500.5", unitPrice: 10_000n, amount: 25_005_000n }, { description: "Delivery", quantity: "1", unitPrice: 5_000n, amount: 5_000n }], result } }),
    );
    expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
    if (process.env.UNIT_PDF_OUT) fs.writeFileSync(process.env.UNIT_PDF_OUT, buf);
  });
});

describe("unit on the shared page and in GSTR-1 (real migrations, in-memory Postgres)", () => {
  let ws = "";
  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    await db.insert(schema.user).values({ id: "un0", name: "U", email: "un0@example.com", emailVerified: true });
    const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: "un0" }).returning();
    ws = w.id;
    await db.insert(schema.businessProfiles).values({ workspaceId: ws, businessName: "Studio", gstin: "27AAAAA0000A1Z5", state: "Maharashtra" });
  });

  const invoice = (lines: object[]) => ({ type: "invoice", issueDate: "2026-12-10", dueDate: "2027-01-10", clientName: "Walk-in", title: "Sale", notes: "", form: { ...base, lines } });
  async function make(lines: object[]) {
    const p = prepareDocument(invoice(lines));
    if (!p.ok) throw new Error(`bad: ${p.error}`);
    const r = await createDocument(db, ws, "un0", p.doc);
    if (!r.ok) throw new Error("create failed");
    await setDocumentStatus(db, ws, r.id, "sent");
    return r.id;
  }

  it("shows the unit under the quantity on the shared page", async () => {
    const id = await make([line({ unit: "KGS", hsn: "1006" }), line({ id: "b", description: "Delivery" })]);
    const s = await createOrRotateShare(db, ws, id);
    if (!s.ok) throw new Error("no share");
    const shared = (await findByToken(db, s.share.token))!;
    const pub = (await loadPublicDocument(shared))!;
    expect(pub.pdf.lines.map((l) => l.unit)).toEqual(["KGS", undefined]);
    const html = renderToStaticMarkup(createElement(PublicDocumentView, { doc: pub, token: s.share.token, beacon: false }));
    expect(html).toContain(">KGS</span>");
    expect(html.match(/>KGS</g)).toHaveLength(1); // only the line that has one
  });

  it("fills the GSTR-1 HSN unit for goods, keeps NA for services, and stops warning once goods have one", async () => {
    await make([line({ unit: "KGS", hsn: "1006", rate: "5" }), line({ id: "s", description: "Design", unit: "NOS", hsn: "998314", unitPrice: "1000", quantity: "1" })]);
    const g = await gstr1(db, ws, "2026-12-01", "2026-12-31");
    const rice = g.hsn.find((h) => h.hsn === "1006")!;
    expect(rice.uqc).toBe("KGS");
    expect(g.hsn.find((h) => h.hsn === "998314")!.uqc).toBe("NA"); // a service ignores the unit
    // the earlier test's goods line (HSN 1006) has a unit too, so nothing is left blank
    expect(g.hsn.filter((h) => h.hsn && !h.uqc)).toHaveLength(0);
    expect(g.issues.some((i) => /unit of measure/.test(i.message))).toBe(false);
  });

  it("still warns for a goods line with no unit, and says how to fix it", async () => {
    await make([line({ id: "g", description: "Tea", hsn: "0902", unitPrice: "50" })]);
    const g = await gstr1(db, ws, "2026-12-01", "2026-12-31");
    expect(g.hsn.find((h) => h.hsn === "0902")!.uqc).toBe("");
    expect(g.issues.find((i) => /no unit of measure is saved/.test(i.message))?.message).toMatch(/Pick a unit on the line items/);
  });
});
