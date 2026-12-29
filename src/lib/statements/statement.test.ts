import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import { schema, type AppDb } from "@/db";
import { createDocument, setDocumentStatus } from "@/lib/documents/repo";
import { prepareDocument } from "@/lib/documents/prepare";
import { recordPayment } from "@/lib/payments/repo";
import { clientCurrencies, clientStatement } from "./statement";

const form = (price: string, extra: Record<string, string> = {}) => ({
  currency: "INR",
  lines: [{ id: "a", description: "Work", quantity: "1", unitPrice: price }],
  discountKind: "none",
  discountValue: "",
  taxKind: "gst_intra",
  gstRatePercent: "18",
  ...extra,
});
const invoice = (clientId: string, date: string, due: string | null, price: string, extra: Record<string, string> = {}) => ({ type: "invoice", clientId, issueDate: date, dueDate: due, clientName: "Sample Retail", title: "Work", notes: "", form: form(price, extra) });
const credit = (clientId: string, date: string, invoiceId: string, price: string) => ({ type: "credit_note", clientId, issueDate: date, invoiceId, clientName: "Sample Retail", title: "Credit", notes: "", form: form(price) });

describe("client statements (real migrations, in-memory Postgres)", () => {
  let db: AppDb;
  const ws: string[] = [];
  const users: string[] = [];
  const client: string[] = [];
  let inv1 = "";

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    for (let i = 0; i < 2; i++) {
      await db.insert(schema.user).values({ id: `st${i}`, name: "U", email: `st${i}@example.com`, emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: `st${i}` }).returning();
      ws.push(w.id);
      users.push(`st${i}`);
      const [c] = await db.insert(schema.clients).values({ workspaceId: w.id, name: "Sample Retail" }).returning();
      client.push(c.id);
    }
    // 1: 1,00,000 + 18% = 1,18,000 on 10 Apr, due 25 Apr. 50,000 received on 5 May.
    inv1 = await make(invoice(client[0], "2026-04-10", "2026-04-25", "100000"), "sent");
    await pay(inv1, 5_000_000n, "2026-05-05");
    // 2: 10,000 + 18% = 11,800 on 1 Jun, due 15 Jun, unpaid.
    await make(invoice(client[0], "2026-06-01", "2026-06-15", "10000"), "sent");
    // Credit note 4,000 + 18% = 4,720 against invoice 1 on 10 Jun.
    await make(credit(client[0], "2026-06-10", inv1, "4000"), "sent");
    // Left out: a draft, a hand-cancelled invoice. Counted elsewhere: a dollar invoice.
    await make(invoice(client[0], "2026-06-02", null, "777"));
    await make(invoice(client[0], "2026-06-03", null, "888"), "void");
    await make(invoice(client[0], "2026-06-04", null, "100", { currency: "USD", taxKind: "none" }), "sent");
    // An invoice cancelled by a full credit note: both lines show and net to zero.
    const inv3 = await make(invoice(client[0], "2026-07-01", null, "1000"), "sent");
    await make(credit(client[0], "2026-07-02", inv3, "1000"), "sent");
    await setDocumentStatus(db, ws[0], inv3, "void");
  });

  async function make(input: unknown, status?: "sent" | "paid" | "void") {
    const p = prepareDocument(input);
    if (!p.ok) throw new Error(`bad: ${p.error}`);
    const r = await createDocument(db, ws[0], users[0], p.doc);
    if (!r.ok) throw new Error("create failed");
    if (status) await setDocumentStatus(db, ws[0], r.id, status);
    return r.id;
  }
  async function pay(id: string, amountMinor: bigint, paidOn: string) {
    const r = await recordPayment(db, ws[0], users[0], { documentId: id, amountMinor, paidOn, method: "upi", note: "" });
    if (!r.ok) throw new Error(`payment: ${r.reason}`);
  }

  it("shows opening balance, a running balance, and the closing balance for one month", async () => {
    const st = await clientStatement(db, ws[0], client[0], "INR", "2026-06-01", "2026-06-30");
    expect(st.opening).toBe(6_800_000n); // 1,18,000 billed less 50,000 received before 1 Jun
    expect(st.entries.map((e) => [e.date, e.kind, e.debit, e.credit, e.balance])).toEqual([
      ["2026-06-01", "invoice", 1_180_000n, 0n, 7_980_000n],
      ["2026-06-10", "credit_note", 0n, 472_000n, 7_508_000n],
    ]);
    expect(st.invoiced).toBe(1_180_000n);
    expect(st.creditedNotes).toBe(472_000n);
    expect(st.received).toBe(0n);
    expect(st.closing).toBe(7_508_000n);
    expect(st.opening + st.invoiced - st.creditedNotes - st.received).toBe(st.closing);
  });

  it("lists each unpaid invoice with its balance and how late it is, and the ageing adds up to what is owed", async () => {
    const st = await clientStatement(db, ws[0], client[0], "INR", "2026-06-01", "2026-06-30");
    expect(st.outstanding.map((o) => [o.daysOverdue, o.balance])).toEqual([
      [66, 6_328_000n], // invoice 1: 1,18,000 - 50,000 - 4,720, due 25 Apr
      [15, 1_180_000n], // invoice 2, due 15 Jun
    ]);
    expect(st.aging).toEqual({ notDue: 0n, d1to30: 1_180_000n, d31to60: 0n, d61to90: 6_328_000n, over90: 0n });
    const owed = st.outstanding.reduce((s, o) => s + o.balance, 0n);
    expect(owed).toBe(st.closing);
  });

  it("includes payments, dated by the day they were received", async () => {
    const st = await clientStatement(db, ws[0], client[0], "INR", "2026-04-01", "2026-05-31");
    expect(st.opening).toBe(0n);
    expect(st.entries.map((e) => [e.kind, e.balance])).toEqual([
      ["invoice", 11_800_000n],
      ["payment", 6_800_000n],
    ]);
    expect(st.entries[1].ref).toMatch(/^RCT-/);
    expect(st.entries[1].detail).toContain("upi");
    expect(st.received).toBe(5_000_000n);
    expect(st.closing).toBe(6_800_000n);
  });

  it("leaves out drafts, hand-cancelled invoices and other currencies, but shows an invoice a credit note cancelled", async () => {
    const st = await clientStatement(db, ws[0], client[0], "INR", "2026-04-01", "2026-12-31");
    expect(st.entries.filter((e) => e.kind === "invoice")).toHaveLength(3); // inv 1, inv 2, the cancelled-by-credit one
    expect(st.entries.filter((e) => e.kind === "credit_note")).toHaveLength(2);
    // The fully credited invoice nets to zero: closing is still invoice 1 + 2 less payments and credit.
    expect(st.closing).toBe(7_508_000n);
    expect(st.outstanding.map((o) => o.balance)).toEqual([6_328_000n, 1_180_000n]);
  });

  it("keeps each currency on its own statement", async () => {
    expect(await clientCurrencies(db, ws[0], client[0])).toEqual(["INR", "USD"]);
    const usd = await clientStatement(db, ws[0], client[0], "USD", "2026-01-01", "2026-12-31");
    expect(usd.entries).toHaveLength(1);
    expect(usd.closing).toBe(10_000n);
  });

  it("shows nothing for another workspace's client, and for a period with no activity", async () => {
    const other = await clientStatement(db, ws[1], client[0], "INR", "2026-01-01", "2026-12-31");
    expect(other.entries).toHaveLength(0);
    expect(other.closing).toBe(0n);
    expect(await clientCurrencies(db, ws[1], client[0])).toEqual([]);
    const quiet = await clientStatement(db, ws[0], client[0], "INR", "2025-01-01", "2025-12-31");
    expect(quiet.entries).toHaveLength(0);
    expect(quiet.opening).toBe(0n);
    expect(quiet.closing).toBe(0n);
  });

  it("measures how late an invoice is to today, not to a period end that is still in the future", async () => {
    const mk = async (input: unknown) => {
      const p = prepareDocument(input);
      if (!p.ok) throw new Error(p.error);
      const r = await createDocument(db, ws[1], users[1], p.doc);
      if (!r.ok) throw new Error("create failed");
      await setDocumentStatus(db, ws[1], r.id, "sent");
    };
    await mk(invoice(client[1], "2026-01-10", "2099-01-20", "1000")); // due far in the future
    await mk(invoice(client[1], "2026-01-11", "2026-02-01", "1000")); // long overdue
    const st = await clientStatement(db, ws[1], client[1], "INR", "2026-01-01", "2099-12-31");
    const byDue = Object.fromEntries(st.outstanding.map((o) => [o.dueDate, o.daysOverdue]));
    expect(byDue["2099-01-20"]).toBe(0); // not due yet, even though the period ends in 2099
    expect(byDue["2026-02-01"]).toBeGreaterThan(0);
    expect(st.aging.notDue).toBe(118_000n); // 1,000 + 18% GST
  });

  it("a period that ends before an invoice is dated does not count it", async () => {
    const st = await clientStatement(db, ws[0], client[0], "INR", "2026-04-01", "2026-04-09");
    expect(st.entries).toHaveLength(0);
    expect(st.outstanding).toHaveLength(0);
  });

  it("a period with only older activity carries the balance forward as opening and closing", async () => {
    const st = await clientStatement(db, ws[0], client[0], "INR", "2027-01-01", "2027-03-31");
    expect(st.entries).toHaveLength(0);
    expect(st.opening).toBe(7_508_000n);
    expect(st.closing).toBe(7_508_000n);
  });
});
