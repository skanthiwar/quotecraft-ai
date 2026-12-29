import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import { schema, type AppDb } from "@/db";
import { todayIst, yearOf } from "@/lib/dates";
import { deletePayment, listPayments, recordPayment } from "@/lib/payments/repo";
import { createDocument, deleteDocument, getDashboardStats, getDocument, listDocuments, setDocumentStatus, updateDocument } from "./repo";
import { prepareDocument } from "./prepare";
import { summaryStatus } from "./status";

const today = todayIst();
const year = yearOf(today);
const TOTAL = 11_800_000n; // 1,00,000 + 18% GST

const form = (price: string) => ({
  currency: "INR",
  lines: [{ id: "a", description: "Work", quantity: "1", unitPrice: price }],
  discountKind: "none",
  discountValue: "",
  taxKind: "gst_intra",
  gstRatePercent: "18",
});
const invoiceInput = { type: "invoice", issueDate: today, dueDate: today, clientName: "Sample Retail", title: "Build", notes: "", form: form("100000") };
const creditInput = (invoiceId: string, price: string) => ({
  type: "credit_note",
  issueDate: today,
  invoiceId,
  clientName: "Sample Retail",
  title: "Credit",
  notes: "",
  form: form(price),
});

describe("credit notes (real migrations, in-memory Postgres)", () => {
  let db: AppDb;
  const ws: string[] = [];
  const users: string[] = [];

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    for (let i = 0; i < 2; i++) {
      await db.insert(schema.user).values({ id: `cn${i}`, name: "U", email: `cn${i}@example.com`, emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: `cn${i}` }).returning();
      ws.push(w.id);
      users.push(`cn${i}`);
    }
  });

  async function mk(input: unknown, w = 0) {
    const p = prepareDocument(input);
    if (!p.ok) throw new Error(`bad: ${p.error}`);
    return createDocument(db, ws[w], users[w], p.doc);
  }
  async function newInvoice(w = 0) {
    const r = await mk(invoiceInput, w);
    if (!r.ok) throw new Error("create");
    await setDocumentStatus(db, ws[w], r.id, "sent");
    return r.id;
  }
  async function newCredit(invoiceId: string, price: string, issued = true, w = 0) {
    const r = await mk(creditInput(invoiceId, price), w);
    if (!r.ok) throw new Error(`credit: ${r.reason}`);
    if (issued) await setDocumentStatus(db, ws[w], r.id, "sent");
    return r.id;
  }
  const statusOf = async (id: string, w = 0) => (await getDocument(db, ws[w], id, "invoice"))!.status;

  it("numbers credit notes CN-year-0001 in their own series", async () => {
    const inv = await newInvoice();
    const r = await mk(creditInput(inv, "1000"));
    const r2 = await mk(creditInput(inv, "1000"));
    expect(r).toMatchObject({ ok: true, number: null }); // a draft has no number yet
    if (!r.ok || !r2.ok) throw new Error("create");
    const numberOf = async (id: string) => (await getDocument(db, ws[0], id, "credit_note"))!.number;
    await setDocumentStatus(db, ws[0], r2.id, "sent"); // numbered in the order they are issued
    await setDocumentStatus(db, ws[0], r.id, "sent");
    expect(await numberOf(r2.id)).toBe(`CN-${year}-0001`);
    expect(await numberOf(r.id)).toBe(`CN-${year}-0002`);
  });

  it("needs a real invoice of the same workspace", async () => {
    const other = await newInvoice(1);
    expect(await mk(creditInput(other, "100"), 0)).toMatchObject({ ok: false, reason: "credit_invoice" });
    expect(await mk(creditInput("11111111-1111-4111-8111-111111111111", "100"))).toMatchObject({ ok: false, reason: "credit_invoice" });
  });

  it("refuses credit notes that add up to more than the invoice", async () => {
    const inv = await newInvoice();
    await newCredit(inv, "60000", false);
    expect(await mk(creditInput(inv, "50000"))).toMatchObject({ ok: false, reason: "credit_limit" });
    // up to exactly the total is fine: 60,000 + 40,000 = 1,00,000 before GST
    expect(await mk(creditInput(inv, "40000"))).toMatchObject({ ok: true });
  });

  it("a cancelled credit note frees its amount; editing excludes itself from the cap", async () => {
    const inv = await newInvoice();
    const a = await newCredit(inv, "100000", false);
    expect(await mk(creditInput(inv, "1"))).toMatchObject({ ok: false, reason: "credit_limit" });
    await setDocumentStatus(db, ws[0], a, "void");
    expect(await mk(creditInput(inv, "1"))).toMatchObject({ ok: true });
    const p = prepareDocument(creditInput(inv, "100000"));
    if (!p.ok) throw new Error("bad");
    // `a` is cancelled; the new 1.00 note is live, so a full-value edit of a would break the cap
    expect(await updateDocument(db, ws[0], a, p.doc)).toBe("credit_limit");
  });

  it("an update cannot move a credit note to another invoice", async () => {
    const inv = await newInvoice();
    const inv2 = await newInvoice();
    const c = await newCredit(inv, "100", false);
    const p = prepareDocument(creditInput(inv2, "100"));
    if (!p.ok) throw new Error("bad");
    expect(await updateDocument(db, ws[0], c, p.doc)).toBe("credit_invoice");
  });

  it("drafts do not change the invoice; issuing one does", async () => {
    const inv = await newInvoice();
    await newCredit(inv, "100000", false);
    expect(await statusOf(inv)).toBe("sent");
  });

  it("a credit note covering the whole invoice with nothing paid cancels it", async () => {
    const inv = await newInvoice();
    await newCredit(inv, "100000");
    expect(await statusOf(inv)).toBe("void");
  });

  it("payment + credit that cover the total mark it Paid; removing either reopens it", async () => {
    const inv = await newInvoice();
    const c = await newCredit(inv, "20000"); // 23,600 with GST
    expect(await statusOf(inv)).toBe("sent");
    const pay = await recordPayment(db, ws[0], users[0], { documentId: inv, amountMinor: TOTAL - 2_360_000n, paidOn: today, method: "upi", note: "" });
    expect(pay).toMatchObject({ ok: true, status: "paid", balanceMinor: 0n });
    // cancelling the credit note leaves a balance again
    await setDocumentStatus(db, ws[0], c, "void");
    expect(await statusOf(inv)).toBe("sent");
    await setDocumentStatus(db, ws[0], c, "sent");
    expect(await statusOf(inv)).toBe("paid");
    // a numbered credit note is part of the series: it cannot be deleted, only cancelled
    expect(await deleteDocument(db, ws[0], c)).toBe(false);
    expect(await statusOf(inv)).toBe("paid");
    await setDocumentStatus(db, ws[0], c, "void");
    expect(await statusOf(inv)).toBe("sent");
  });

  it("payments are capped at the balance after credits", async () => {
    const inv = await newInvoice();
    await newCredit(inv, "50000"); // 59,000
    const r = await recordPayment(db, ws[0], users[0], { documentId: inv, amountMinor: TOTAL - 5_900_000n + 1n, paidOn: today, method: "upi", note: "" });
    expect(r.ok).toBe(false);
    const ok = await recordPayment(db, ws[0], users[0], { documentId: inv, amountMinor: TOTAL - 5_900_000n, paidOn: today, method: "upi", note: "" });
    expect(ok).toMatchObject({ ok: true, status: "paid" });
    const [row] = await listPayments(db, ws[0], inv);
    await deletePayment(db, ws[0], inv, row.id);
    expect(await statusOf(inv)).toBe("sent");
  });

  it("list and summary: credited value makes a part-paid look right, and unpaid drops", async () => {
    const inv = await newInvoice(1);
    await recordPayment(db, ws[1], users[1], { documentId: inv, amountMinor: 1_000_000n, paidOn: today, method: "upi", note: "" });
    const before = (await listDocuments(db, ws[1], "invoice", 100, null)).find((d) => d.id === inv)!;
    expect(before.creditedMinor).toBe(0n);
    expect(summaryStatus(before, today)).toBe("partial");
    const unpaidBefore = (await getDashboardStats(db, ws[1], { today })).unpaidInrMinor;
    await newCredit(inv, "50000", true, 1); // 59,000
    const after = (await listDocuments(db, ws[1], "invoice", 100, null)).find((d) => d.id === inv)!;
    expect(after.creditedMinor).toBe(5_900_000n);
    expect((await getDashboardStats(db, ws[1], { today })).unpaidInrMinor).toBe(unpaidBefore - 5_900_000n);
  });
});
