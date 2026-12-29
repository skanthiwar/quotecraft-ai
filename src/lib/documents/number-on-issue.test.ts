import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";

let db: AppDb;
let sessionWorkspace = "";
let sessionUser = "";
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("next/link", () => ({ default: (p: { href: string; children: unknown; className?: string }) => createElement("a", { href: p.href, className: p.className }, p.children as never) }));
vi.mock("@/lib/auth/session", () => ({
  getSessionFromRequest: async () => (sessionWorkspace ? { user: { id: sessionUser, name: "U", email: "u@example.com" }, workspaceId: sessionWorkspace, role: "owner" } : null),
  unauthorized: () => Response.json({ error: "Your session has ended." }, { status: 401 }),
}));

import { DELETE as deleteRoute } from "@/app/api/documents/[id]/route";
import { PUT as statusRoute } from "@/app/api/documents/[id]/status/route";
import { POST as paymentRoute } from "@/app/api/invoices/[id]/payments/route";
import { DocumentList } from "@/components/documents/document-list";
import { PaymentsPanel } from "@/components/invoices/payments-panel";
import { counterYear, MAX_TAX_SERIES } from "./numbers";
import { prepareDocument } from "./prepare";
import { changeDocumentStatus, createDocument, getDocument, listDocuments, removeDocument, updateDocument } from "./repo";
import { recordPayment } from "@/lib/payments/repo";
import { gstr1 } from "@/lib/reports/gstr1";
import { todayIst } from "@/lib/dates";

const form = { currency: "INR", lines: [{ id: "a", description: "Design work", quantity: "1", unitPrice: "10000" }], discountKind: "none", discountValue: "", taxKind: "gst_intra", gstRatePercent: "18" } as const;
const today = todayIst();
const year = today.slice(0, 4);
const body = (type: "invoice" | "quotation", extra: object = {}) => ({ type, issueDate: today, ...(type === "invoice" ? { dueDate: today } : { validUntil: today }), clientName: "Sample Retail", title: "Work", notes: "", form, ...extra });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (method: string, payload?: unknown) => new Request("https://app.example.com/api/x", { method, headers: { "content-type": "application/json" }, body: payload ? JSON.stringify(payload) : undefined });

describe("invoices and credit notes are numbered when issued (real migrations, in-memory Postgres)", () => {
  let n = 0;
  beforeAll(async () => {
    db = drizzle(new PGlite(), { schema }) as unknown as AppDb;
    await migrate(db as never, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  });
  async function workspace(style?: "financial") {
    n += 1;
    sessionUser = `noi${n}`;
    await db.insert(schema.user).values({ id: sessionUser, name: "U", email: `${sessionUser}@example.com`, emailVerified: true });
    const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: sessionUser, ...(style ? { numberStyle: style } : {}) }).returning();
    await db.insert(schema.businessProfiles).values({ workspaceId: w.id, businessName: "Studio", gstin: "27AAAAA0000A1Z5", state: "Maharashtra" });
    sessionWorkspace = w.id;
    return w.id;
  }
  async function make(w: string, type: "invoice" | "quotation" = "invoice", extra: object = {}) {
    const p = prepareDocument(body(type, extra));
    if (!p.ok) throw new Error(p.error);
    const r = await createDocument(db, w, sessionUser, p.doc);
    if (!r.ok) throw new Error(`create: ${r.reason}`);
    return r;
  }
  async function credit(w: string, invoiceId: string, price = "1000") {
    const p = prepareDocument({ type: "credit_note", invoiceId, issueDate: today, clientName: "Sample Retail", title: "Refund", notes: "", form: { ...form, lines: [{ id: "a", description: "Refund", quantity: "1", unitPrice: price }] } });
    if (!p.ok) throw new Error(p.error);
    return createDocument(db, w, sessionUser, p.doc);
  }
  const row = async (id: string) => (await db.select().from(schema.documents).where(eq(schema.documents.id, id)))[0];
  const last = async (w: string, type: "invoice" | "credit_note") => (await db.select().from(schema.documentCounters).where(eq(schema.documentCounters.workspaceId, w))).find((c) => c.type === type)?.last ?? 0;

  it("a draft invoice has no number, saving it again changes nothing, and a quotation is still numbered on first save", async () => {
    const w = await workspace();
    const inv = await make(w);
    const q = await make(w, "quotation");
    expect(inv.number).toBeNull();
    expect(q.number).toBe(`QT-${year}-0001`);
    const p = prepareDocument(body("invoice", { title: "Edited" }));
    if (!p.ok) throw new Error("prepare");
    expect(await updateDocument(db, w, inv.id, p.doc)).toBe("ok");
    expect((await row(inv.id)).number).toBeNull();
    expect(await last(w, "invoice")).toBe(0); // nothing has been used up
  });

  it("marking it Sent or Paid gives the number; cancelling a draft does not use one up", async () => {
    const w = await workspace();
    const a = await make(w);
    const b = await make(w);
    const c = await make(w);
    expect(await changeDocumentStatus(db, w, a.id, "sent")).toBe("ok");
    expect((await row(a.id)).number).toBe(`INV-${year}-0001`);
    expect(await changeDocumentStatus(db, w, b.id, "void")).toBe("ok"); // a draft nobody wants: never issued, so no number
    expect((await row(b.id)).number).toBeNull();
    expect(await changeDocumentStatus(db, w, c.id, "paid")).toBe("ok");
    expect((await row(c.id)).number).toBe(`INV-${year}-0002`); // no hole where the cancelled draft was
    expect(await changeDocumentStatus(db, w, a.id, "void")).toBe("ok"); // cancelling an ISSUED invoice keeps its number
    expect((await row(a.id)).number).toBe(`INV-${year}-0001`);
  });

  it("numbers follow the order of issuing, and a number is never changed, removed or reused", async () => {
    const w = await workspace();
    const [a, b, c] = [await make(w), await make(w), await make(w)];
    await changeDocumentStatus(db, w, c.id, "sent");
    await changeDocumentStatus(db, w, a.id, "sent");
    expect([(await row(c.id)).number, (await row(a.id)).number]).toEqual([`INV-${year}-0001`, `INV-${year}-0002`]);
    await changeDocumentStatus(db, w, a.id, "draft"); // back to draft: it was issued once, so the number stays
    expect((await row(a.id)).number).toBe(`INV-${year}-0002`);
    await changeDocumentStatus(db, w, b.id, "sent");
    expect((await row(b.id)).number).toBe(`INV-${year}-0003`);
    await changeDocumentStatus(db, w, a.id, "sent"); // issued again: the same number, not a new one
    expect((await row(a.id)).number).toBe(`INV-${year}-0002`);
    expect(await last(w, "invoice")).toBe(3);
  });

  it("drafts that are thrown away leave no gap", async () => {
    const w = await workspace();
    const keep = await make(w);
    const gone1 = await make(w);
    const gone2 = await make(w);
    expect(await removeDocument(db, w, gone1.id)).toBe("ok");
    expect(await removeDocument(db, w, gone2.id)).toBe("ok");
    await changeDocumentStatus(db, w, keep.id, "sent");
    expect((await row(keep.id)).number).toBe(`INV-${year}-0001`);
    const g = await gstr1(db, w, `${year}-01-01`, `${year}-12-31`);
    expect(g.docs.every((s) => s.gaps.length === 0)).toBe(true);
  });

  it("issuing at the same moment never gives two documents the same number", async () => {
    const w = await workspace();
    const drafts = await Promise.all(Array.from({ length: 6 }, () => make(w)));
    const results = await Promise.all(drafts.map((d) => changeDocumentStatus(db, w, d.id, "sent")));
    expect(results.every((r) => r === "ok")).toBe(true);
    const numbers = (await Promise.all(drafts.map((d) => row(d.id)))).map((r) => r.number!).sort();
    expect(numbers).toEqual(["1", "2", "3", "4", "5", "6"].map((i) => `INV-${year}-000${i}`));
    // and the same document issued twice at once is numbered once
    const d = await make(w);
    await Promise.all([changeDocumentStatus(db, w, d.id, "sent"), changeDocumentStatus(db, w, d.id, "paid")]);
    expect((await row(d.id)).number).toBe(`INV-${year}-0007`);
    expect(await last(w, "invoice")).toBe(7);
  });

  it("a status that does not fit the document uses no number", async () => {
    const w = await workspace();
    const inv = await make(w);
    expect(await changeDocumentStatus(db, w, inv.id, "accepted")).toBe("not_found"); // an invoice cannot be accepted
    expect(await changeDocumentStatus(db, w, "00000000-0000-4000-8000-000000000000", "sent")).toBe("not_found");
    const q = await make(w, "quotation");
    expect(await changeDocumentStatus(db, w, q.id, "paid")).toBe("not_found");
    expect(await last(w, "invoice")).toBe(0);
    await changeDocumentStatus(db, w, inv.id, "sent");
    const other = await workspace();
    expect(await changeDocumentStatus(db, other, inv.id, "void")).toBe("not_found"); // another workspace's document
    expect((await row(inv.id)).status).toBe("sent");
  });

  it("credit notes are numbered the same way, and only against an issued invoice", async () => {
    const w = await workspace();
    const inv = await make(w);
    expect(await credit(w, inv.id)).toEqual({ ok: false, reason: "credit_invoice" }); // a draft invoice has not been issued
    await changeDocumentStatus(db, w, inv.id, "sent");
    const cn = await credit(w, inv.id);
    if (!cn.ok) throw new Error("credit");
    expect(cn.number).toBeNull();
    await changeDocumentStatus(db, w, cn.id, "sent");
    expect((await row(cn.id)).number).toBe(`CN-${year}-0001`);
    expect(await changeDocumentStatus(db, w, cn.id, "paid")).toBe("not_found"); // a credit note cannot be paid, and uses nothing
    expect(await last(w, "credit_note")).toBe(1);
  });

  it("when the financial-year series is full, the invoice stays a draft and nothing changes", async () => {
    const w = await workspace("financial");
    await db.insert(schema.documentCounters).values({ workspaceId: w, type: "invoice", year: counterYear("financial", today), last: MAX_TAX_SERIES });
    const inv = await make(w);
    expect(await changeDocumentStatus(db, w, inv.id, "sent")).toBe("series_full");
    expect(await row(inv.id)).toMatchObject({ status: "draft", number: null });
    const res = await statusRoute(req("PUT", { status: "sent" }), ctx(inv.id));
    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatch(/numbers have run out/);
    const q = await make(w, "quotation"); // other things are still numbered
    expect(q.number).toMatch(/^QT-/);
  });

  it("a numbered invoice or credit note cannot be deleted, only cancelled; drafts, quotations and unnumbered documents can", async () => {
    const w = await workspace();
    const issued = await make(w);
    await changeDocumentStatus(db, w, issued.id, "sent");
    expect(await removeDocument(db, w, issued.id)).toBe("numbered");
    await changeDocumentStatus(db, w, issued.id, "void"); // cancelled: still has its number
    expect(await removeDocument(db, w, issued.id)).toBe("numbered");
    const back = await make(w);
    await changeDocumentStatus(db, w, back.id, "sent");
    await changeDocumentStatus(db, w, back.id, "draft"); // numbered draft (it was issued once)
    expect(await removeDocument(db, w, back.id)).toBe("numbered");
    const inv2 = await make(w);
    await changeDocumentStatus(db, w, inv2.id, "sent");
    const note = await credit(w, inv2.id);
    if (!note.ok) throw new Error("credit");
    await changeDocumentStatus(db, w, note.id, "sent");
    expect(await removeDocument(db, w, note.id)).toBe("numbered");
    // these can go
    const draft = await make(w);
    const quote = await make(w, "quotation");
    await changeDocumentStatus(db, w, quote.id, "sent");
    expect(await removeDocument(db, w, draft.id)).toBe("ok");
    expect(await removeDocument(db, w, quote.id)).toBe("ok");
    expect(await removeDocument(db, w, draft.id)).toBe("not_found");
    // a draft cancelled before it was ever issued has no number, so it can still be deleted
    const unwanted = await make(w);
    await changeDocumentStatus(db, w, unwanted.id, "void");
    expect(await removeDocument(db, w, unwanted.id)).toBe("ok");
    expect(await getDocument(db, w, issued.id, "invoice")).not.toBeNull();
  });

  it("the delete and status routes say it plainly", async () => {
    const w = await workspace();
    const inv = await make(w);
    await statusRoute(req("PUT", { status: "sent" }), ctx(inv.id));
    expect((await row(inv.id)).number).toBe(`INV-${year}-0001`);
    const res = await deleteRoute(req("DELETE"), ctx(inv.id));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/Mark it as Cancelled instead/);
    expect(await row(inv.id)).toBeTruthy();
    const draft = await make(w);
    expect((await deleteRoute(req("DELETE"), ctx(draft.id))).status).toBe(200);
  });

  it("a payment can only be recorded on an issued invoice", async () => {
    const w = await workspace();
    const inv = await make(w);
    const pay = { documentId: inv.id, amountMinor: 100n, paidOn: today, method: "upi" as const, note: "" };
    expect(await recordPayment(db, w, sessionUser, pay)).toEqual({ ok: false, reason: "draft" });
    expect(await listDocuments(db, w, "invoice", 10, "draft")).toHaveLength(1); // still a draft, still no number
    expect((await row(inv.id)).number).toBeNull();
    const res = await paymentRoute(req("POST", { amount: "1", paidOn: today, method: "upi", note: "" }), ctx(inv.id));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/Mark the invoice as Sent first/);
    await changeDocumentStatus(db, w, inv.id, "sent");
    expect((await recordPayment(db, w, sessionUser, pay)).ok).toBe(true);
  });

  it("the screens: a numbered invoice has no delete button, a draft does, and a draft's payments box says to mark it Sent", () => {
    const base = { clientName: "Sample Retail", validUntil: null, dueDate: null, paidMinor: 0n, creditedMinor: 0n, title: "Work", currency: "INR", totalMinor: 100n, updatedAt: new Date("2026-12-01") } as const;
    const docs = [
      { ...base, id: "i1", type: "invoice", number: "INV-2026-0001", status: "sent" },
      { ...base, id: "i2", type: "invoice", number: null, status: "draft" },
      { ...base, id: "c1", type: "credit_note", number: "CN-2026-0001", status: "sent" },
      { ...base, id: "q1", type: "quotation", number: "QT-2026-0001", status: "sent" },
    ] as never;
    const html = renderToStaticMarkup(createElement(DocumentList, { docs }));
    expect(html.match(/aria-label="Delete /g)).toHaveLength(2); // the draft invoice and the quotation only
    expect(html.match(/new\?copy=/g)).toHaveLength(4); // every row can still be duplicated
    const props = { invoiceId: "i2", currency: "INR", totalMinor: "100", cancelled: false, today, creditNotes: [], payments: [] } as never;
    const draftPanel = renderToStaticMarkup(createElement(PaymentsPanel, { ...(props as object), draft: true } as never));
    expect(draftPanel).toContain("Mark this invoice as Sent first");
    expect(draftPanel).not.toContain("Record a payment");
    expect(draftPanel).not.toContain("Create credit note");
    const sentPanel = renderToStaticMarkup(createElement(PaymentsPanel, props));
    expect(sentPanel).toContain("Record a payment");
    expect(sentPanel).not.toContain("Mark this invoice as Sent first");
  });
});
