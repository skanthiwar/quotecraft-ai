import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import { schema, type AppDb } from "@/db";
import { addDays, todayIst, yearOf } from "@/lib/dates";
import { searchWorkspace } from "@/lib/search";
import { createTemplateFromDocument } from "@/lib/templates/repo";
import { prepareDocument } from "./prepare";
import { createDocument, getDashboardStats, getDocument, listDocuments, setDocumentStatus, updateDocument } from "./repo";
import { invoiceDisplayStatus, isStatusFor, statusesFor, summaryStatus } from "./status";

const today = todayIst();
const year = yearOf(today);

const invoice = (over: Record<string, unknown> = {}) => ({
  type: "invoice",
  issueDate: today,
  dueDate: addDays(today, 15),
  reference: "Quotation QT-2026-0007",
  clientName: "Northwind Retail",
  title: "Website build",
  notes: "",
  form: {
    currency: "INR",
    lines: [
      { id: "a", description: "Design", quantity: "1", unitPrice: "45000", hsn: "998314" },
      { id: "b", description: "Build", quantity: "2", unitPrice: "40000" },
    ],
    discountKind: "none",
    discountValue: "",
    taxKind: "gst_intra",
    gstRatePercent: "18",
  },
  ...over,
});
const quotation = () => ({ ...invoice(), type: "quotation", validUntil: addDays(today, 30), dueDate: undefined, reference: undefined });

function ok(input: unknown) {
  const r = prepareDocument(input);
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.doc;
}

describe("preparing an invoice", () => {
  it("computes the total itself, from the lines and GST: (45,000 + 80,000) + 18% = 1,47,500", () => {
    const doc = ok(invoice());
    expect(doc).toMatchObject({ type: "invoice", currency: "INR", totalMinor: 14_750_000n });
  });

  it("ignores any total the browser claims", () => {
    expect(ok({ ...invoice(), totalMinor: "1", total: 1 }).totalMinor).toBe(14_750_000n);
  });

  it("keeps the due date, reference and HSN code in the stored content", () => {
    const json = JSON.stringify(ok(invoice()).content);
    expect(json).toContain(addDays(today, 15));
    expect(json).toContain("Quotation QT-2026-0007");
    expect(json).toContain("998314");
  });

  it("supports per-line GST rates like quotations do", () => {
    const q = invoice();
    (q.form.lines[0] as Record<string, string>).taxRate = "5";
    expect(ok(q).totalMinor).toBe(4_500_000n + 225_000n + 8_000_000n + 1_440_000n);
  });

  it("refuses a due date before the invoice date, and unreadable numbers", () => {
    expect(prepareDocument(invoice({ dueDate: addDays(today, -1) })).ok).toBe(false);
    const bad = invoice();
    bad.form.lines[0].unitPrice = "abc";
    expect(prepareDocument(bad).ok).toBe(false);
  });

  it("allows no due date at all", () => {
    expect(ok(invoice({ dueDate: null })).totalMinor).toBe(14_750_000n);
  });
});

describe("invoice statuses", () => {
  it("offers paid and cancelled for invoices, accepted and declined for quotations", () => {
    expect(statusesFor("invoice")).toEqual(["draft", "sent", "paid", "void"]);
    expect(statusesFor("quotation")).toEqual(["draft", "sent", "accepted", "rejected"]);
    expect(isStatusFor("invoice", "paid")).toBe(true);
    expect(isStatusFor("invoice", "accepted")).toBe(false);
    expect(isStatusFor("quotation", "paid")).toBe(false);
    expect(isStatusFor("proposal", "void")).toBe(false);
  });

  it("shows Overdue only for a sent invoice past its due date", () => {
    expect(invoiceDisplayStatus("sent", "2026-01-01", "2026-01-02")).toBe("overdue");
    expect(invoiceDisplayStatus("sent", "2026-01-02", "2026-01-02")).toBe("sent"); // due today is not overdue yet
    expect(invoiceDisplayStatus("draft", "2026-01-01", "2026-01-02")).toBe("draft"); // never sent, so not overdue
    expect(invoiceDisplayStatus("paid", "2026-01-01", "2026-01-02")).toBe("paid");
    expect(invoiceDisplayStatus("void", "2026-01-01", "2026-01-02")).toBe("void");
    expect(invoiceDisplayStatus("sent", null, "2026-01-02")).toBe("sent");
  });

  it("picks the right rule for each kind of document", () => {
    const base = { status: "sent" as const, validUntil: "2026-01-01", dueDate: "2026-01-01" };
    expect(summaryStatus({ ...base, type: "invoice" }, "2026-02-01")).toBe("overdue");
    expect(summaryStatus({ ...base, type: "quotation" }, "2026-02-01")).toBe("expired");
  });
});

describe("invoices in storage (real migrations, in-memory Postgres)", () => {
  let db: AppDb;
  const ws: string[] = [];
  const users: string[] = [];

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    for (let i = 0; i < 2; i++) {
      await db.insert(schema.user).values({ id: `inv${i}`, name: "U", email: `inv${i}@example.com`, emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: `inv${i}` }).returning();
      ws.push(w.id);
      users.push(`inv${i}`);
    }
  });

  const create = async (w: number, input: unknown) => {
    const r = await createDocument(db, ws[w], users[w], ok(input));
    if (!r.ok) throw new Error("create failed");
    return r;
  };

  const numberOf = async (w: number, id: string) => (await getDocument(db, ws[w], id, "invoice"))!.number;

  it("gives an invoice no number as a draft, then INV-<year>-0001 in the order invoices are ISSUED, separate from quotations", async () => {
    const a = await create(0, invoice());
    const q = await create(0, quotation());
    const b = await create(0, invoice());
    expect(a.number).toBeNull(); // a draft that is thrown away leaves no gap in the series
    expect(b.number).toBeNull();
    expect(q.number).toBe(`QT-${year}-0001`); // quotations are not tax documents: numbered on first save as before
    await setDocumentStatus(db, ws[0], b.id, "sent"); // issued first, so it is number 1 even though it was saved second
    await setDocumentStatus(db, ws[0], a.id, "sent");
    expect(await numberOf(0, b.id)).toBe(`INV-${year}-0001`);
    expect(await numberOf(0, a.id)).toBe(`INV-${year}-0002`);
  });

  it("gives each workspace its own invoice numbers", async () => {
    const r = await create(1, invoice());
    await setDocumentStatus(db, ws[1], r.id, "sent");
    expect(await numberOf(1, r.id)).toBe(`INV-${year}-0001`);
    await setDocumentStatus(db, ws[1], r.id, "void"); // cancelled: keeps its number, and stays out of the unpaid figures below
  });

  it("keeps an invoice's number when it is edited", async () => {
    const created = await create(0, invoice());
    expect(await updateDocument(db, ws[0], created.id, ok(invoice({ title: "Changed" })))).toBe("ok");
    const after = await getDocument(db, ws[0], created.id, "invoice");
    expect(after).toMatchObject({ number: created.number, title: "Changed" });
  });

  it("is never readable as another kind of document or from another workspace", async () => {
    const created = await create(0, invoice());
    expect(await getDocument(db, ws[0], created.id, "quotation")).toBeNull();
    expect(await getDocument(db, ws[1], created.id, "invoice")).toBeNull();
    expect(await updateDocument(db, ws[0], created.id, ok(quotation()))).toBe("not_found");
  });

  it("lists invoices with their due date, filtered by status", async () => {
    const list = await listDocuments(db, ws[0], "invoice");
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((d) => d.type === "invoice" && d.dueDate === addDays(today, 15))).toBe(true);
    expect(await listDocuments(db, ws[0], "invoice", 100, "paid")).toHaveLength(0);
  });

  it("only allows statuses that fit the document: paid for invoices, accepted for quotations", async () => {
    const inv = await create(0, invoice());
    const quote = await create(0, quotation());
    expect(await setDocumentStatus(db, ws[0], inv.id, "paid")).toBe(true);
    expect((await getDocument(db, ws[0], inv.id, "invoice"))?.status).toBe("paid");
    expect(await setDocumentStatus(db, ws[0], inv.id, "accepted")).toBe(false);
    expect(await setDocumentStatus(db, ws[0], quote.id, "paid")).toBe(false);
    expect(await setDocumentStatus(db, ws[0], quote.id, "accepted")).toBe(true);
    expect(await setDocumentStatus(db, ws[1], inv.id, "void")).toBe(false); // another workspace
    expect((await getDocument(db, ws[0], inv.id, "invoice"))?.status).toBe("paid");
  });

  it("dashboard: invoices have their own figures and never inflate the quotation ones", async () => {
    const before = await getDashboardStats(db, ws[1], { today });
    const inv = await create(1, invoice());
    await setDocumentStatus(db, ws[1], inv.id, "sent");
    const late = await create(1, invoice({ dueDate: addDays(today, -3), issueDate: addDays(today, -10) }));
    await setDocumentStatus(db, ws[1], late.id, "sent");
    const paid = await create(1, invoice());
    await setDocumentStatus(db, ws[1], paid.id, "paid");

    const s = await getDashboardStats(db, ws[1], { today });
    expect(s.invoices).toBe(before.invoices + 3);
    expect(s.unpaid).toBe(2);
    expect(s.unpaidInrMinor).toBe(2n * 14_750_000n);
    expect(s.overdue).toBe(1);
    expect(s.paid).toBe(1);
    expect(s.paidInrMinor).toBe(14_750_000n);
    // The quotation figures are untouched by invoices.
    expect(s.quotations).toBe(before.quotations);
    expect(s.quotedInrMinor).toBe(before.quotedInrMinor);
    expect(s.sent).toBe(before.sent);
    expect(s.accepted).toBe(before.accepted);
  });

  it("is found by search, by number and by title", async () => {
    const created = await create(0, invoice({ title: "Searchable invoice title" }));
    await setDocumentStatus(db, ws[0], created.id, "sent"); // a number is given when it is issued
    const byTitle = await searchWorkspace(db, ws[0], "Searchable invoice");
    expect(byTitle.documents.map((d) => d.id)).toContain(created.id);
    const byNumber = await searchWorkspace(db, ws[0], (await numberOf(0, created.id))!);
    expect(byNumber.documents.map((d) => d.id)).toContain(created.id);
    expect((await searchWorkspace(db, ws[1], "Searchable invoice")).documents).toHaveLength(0);
  });

  it("cannot be saved as a template", async () => {
    const created = await create(0, invoice());
    const r = await createTemplateFromDocument(db, ws[0], users[0], { documentId: created.id, name: "x", description: "" });
    expect(r).toEqual({ ok: false, reason: "not_found" });
  });
});
