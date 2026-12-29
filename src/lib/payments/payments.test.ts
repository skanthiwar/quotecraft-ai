import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import { schema, type AppDb } from "@/db";
import { addDays, todayIst, yearOf } from "@/lib/dates";
import { prepareDocument } from "@/lib/documents/prepare";
import { createDocument, deleteDocument, getDashboardStats, getDocument, listDocuments, setDocumentStatus } from "@/lib/documents/repo";
import { summaryStatus } from "@/lib/documents/status";
import { balanceMinor, deletePayment, getPayment, listPayments, recordPayment, sumPayments } from "./repo";

const today = todayIst();
const year = yearOf(today);
const TOTAL = 11_800_000n; // 1,00,000 + 18% GST = 1,18,000.00

const invoice = (over: Record<string, unknown> = {}) => ({
  type: "invoice",
  issueDate: today,
  dueDate: addDays(today, 15),
  clientName: "Sample Retail",
  title: "Build",
  notes: "",
  form: { currency: "INR", lines: [{ id: "a", description: "Work", quantity: "1", unitPrice: "100000" }], discountKind: "none", discountValue: "", taxKind: "gst_intra", gstRatePercent: "18" },
  ...over,
});

describe("payments (real migrations, in-memory Postgres)", () => {
  let db: AppDb;
  const ws: string[] = [];
  const users: string[] = [];

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    for (let i = 0; i < 2; i++) {
      await db.insert(schema.user).values({ id: `pay${i}`, name: "U", email: `pay${i}@example.com`, emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: `pay${i}` }).returning();
      ws.push(w.id);
      users.push(`pay${i}`);
    }
  });

  async function newInvoice(w = 0, status: "draft" | "sent" = "sent") {
    const prepared = prepareDocument(invoice());
    if (!prepared.ok) throw new Error("bad");
    const r = await createDocument(db, ws[w], users[w], prepared.doc);
    if (!r.ok) throw new Error("create");
    if (status === "sent") await setDocumentStatus(db, ws[w], r.id, "sent");
    return r.id;
  }
  const pay = (id: string, amountMinor: bigint, extra: Partial<{ paidOn: string; method: "upi" | "cash"; note: string }> = {}, w = 0) =>
    recordPayment(db, ws[w], users[w], { documentId: id, amountMinor, paidOn: today, method: "upi", note: "", ...extra });

  it("records a part payment: balance falls, the invoice stays Sent, a receipt number is issued", async () => {
    const id = await newInvoice();
    const r = await pay(id, 5_000_000n);
    expect(r).toMatchObject({ ok: true, paidMinor: 5_000_000n, balanceMinor: TOTAL - 5_000_000n, status: "sent" });
    expect(r.ok && r.receiptNumber).toBe(`RCT-${year}-0001`);
    expect((await getDocument(db, ws[0], id, "invoice"))?.status).toBe("sent");
  });

  it("marks the invoice Paid when the last rupee arrives, and numbers receipts in sequence", async () => {
    const id = await newInvoice();
    expect(await pay(id, 6_800_000n)).toMatchObject({ ok: true, status: "sent" });
    const last = await pay(id, 5_000_000n);
    expect(last).toMatchObject({ ok: true, balanceMinor: 0n, status: "paid" });
    expect((await getDocument(db, ws[0], id, "invoice"))?.status).toBe("paid");
    const rows = await listPayments(db, ws[0], id);
    expect(rows).toHaveLength(2);
    expect(sumPayments(rows)).toBe(TOTAL);
    expect(new Set(rows.map((r) => r.receiptNumber)).size).toBe(2);
  });

  it("refuses more than the balance, and records nothing", async () => {
    const id = await newInvoice();
    await pay(id, 11_000_000n);
    const r = await pay(id, 900_000n); // balance is only 8,00,000... 800000 paise = 8,000.00
    expect(r).toEqual({ ok: false, reason: "too_much", balanceMinor: 800_000n });
    expect((await listPayments(db, ws[0], id))).toHaveLength(1);
  });

  it("cannot be overpaid by simultaneous payments", async () => {
    const id = await newInvoice();
    const results = await Promise.all(Array.from({ length: 6 }, () => pay(id, 4_000_000n)));
    const accepted = results.filter((r) => r.ok).length;
    expect(accepted).toBe(2); // 2 x 40,000 fits in 1,18,000; a third would not... 3 x 40,000 = 1,20,000 > 1,18,000
    expect(sumPayments(await listPayments(db, ws[0], id))).toBeLessThanOrEqual(TOTAL);
  });

  it("deleting a payment puts a Paid invoice back to Sent and frees the balance", async () => {
    const id = await newInvoice();
    const full = await pay(id, TOTAL);
    expect(full.ok && full.status).toBe("paid");
    const [row] = await listPayments(db, ws[0], id);
    expect(await deletePayment(db, ws[0], id, row.id)).toBe(true);
    expect((await getDocument(db, ws[0], id, "invoice"))?.status).toBe("sent");
    expect(await listPayments(db, ws[0], id)).toHaveLength(0);
    // The receipt number is not reused.
    const again = await pay(id, 100_000n);
    expect(again.ok && again.receiptNumber).not.toBe(row.receiptNumber);
  });

  it("will not take payments on a cancelled invoice, a quotation, or another workspace's invoice", async () => {
    const cancelled = await newInvoice();
    await setDocumentStatus(db, ws[0], cancelled, "void");
    expect(await pay(cancelled, 100n)).toMatchObject({ ok: false, reason: "void" });

    const q = prepareDocument({ ...invoice(), type: "quotation", dueDate: undefined, validUntil: addDays(today, 30) });
    if (!q.ok) throw new Error("bad");
    const quote = await createDocument(db, ws[0], users[0], q.doc);
    if (!quote.ok) throw new Error("create");
    expect(await pay(quote.id, 100n)).toMatchObject({ ok: false, reason: "not_found" });

    const mine = await newInvoice(0);
    expect(await pay(mine, 100n, {}, 1)).toMatchObject({ ok: false, reason: "not_found" });
    expect(await listPayments(db, ws[1], mine)).toHaveLength(0);
  });

  it("only the owning workspace can delete or read a payment", async () => {
    const id = await newInvoice();
    const r = await pay(id, 100n);
    if (!r.ok) throw new Error("pay");
    expect(await deletePayment(db, ws[1], id, r.id)).toBe(false);
    expect(await getPayment(db, ws[1], id, r.id)).toBeNull();
    expect(await getPayment(db, ws[0], id, r.id)).toMatchObject({ amountMinor: 100n });
  });

  it("lists show Part paid, but Overdue still wins when it is late", async () => {
    const id = await newInvoice();
    await pay(id, 1_000_000n);
    const [row] = (await listDocuments(db, ws[0], "invoice", 200)).filter((d) => d.id === id);
    expect(row.paidMinor).toBe(1_000_000n);
    expect(summaryStatus(row, today)).toBe("partial");
    expect(summaryStatus(row, addDays(today, 20))).toBe("overdue");
  });

  it("dashboard 'unpaid' is the balance still owed, not the full invoice total", async () => {
    const before = await getDashboardStats(db, ws[1], { today });
    const id = await newInvoice(1);
    await pay(id, 3_000_000n, {}, 1);
    const after = await getDashboardStats(db, ws[1], { today });
    expect(after.unpaid - before.unpaid).toBe(1);
    expect(after.unpaidInrMinor - before.unpaidInrMinor).toBe(TOTAL - 3_000_000n);
  });

  it("payments disappear with their invoice", async () => {
    const id = await newInvoice();
    await pay(id, 100n);
    // The app refuses to delete a numbered invoice (it is cancelled instead); this checks the database itself drops the payments.
    expect(await deleteDocument(db, ws[0], id)).toBe(false);
    await db.delete(schema.documents).where(eq(schema.documents.id, id));
    expect(await db.select().from(schema.payments).where(eq(schema.payments.documentId, id))).toHaveLength(0);
  });

  it("balance maths", () => {
    expect(balanceMinor(100n, 40n)).toBe(60n);
    expect(balanceMinor(100n, 130n)).toBe(-30n); // invoice edited down after payments: shows as overpaid
  });
});
