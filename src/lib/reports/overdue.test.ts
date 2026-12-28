import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import { schema, type AppDb } from "@/db";
import { createDocument, setDocumentStatus } from "@/lib/documents/repo";
import { prepareDocument } from "@/lib/documents/prepare";
import { recordPayment } from "@/lib/payments/repo";
import { unpaidInvoices } from "./overdue";

const TODAY = "2026-12-28";
const form = (price: string, extra: Record<string, string> = {}) => ({ currency: "INR", lines: [{ id: "a", description: "Work", quantity: "1", unitPrice: price }], discountKind: "none", discountValue: "", taxKind: "gst_intra", gstRatePercent: "18", ...extra });
const invoice = (client: string, due: string | null, price: string, extra: Record<string, string> = {}) => ({ type: "invoice", issueDate: "2026-09-01", dueDate: due, clientName: client, title: "Work", notes: "", form: form(price, extra) });

describe("unpaid invoices (real migrations, in-memory Postgres)", () => {
  let db: AppDb;
  const ws: string[] = [];
  const users: string[] = [];
  const ids: Record<string, string> = {};

  async function make(key: string, input: unknown, status?: "sent" | "paid" | "void", w = 0) {
    const p = prepareDocument(input);
    if (!p.ok) throw new Error(`bad: ${p.error}`);
    const r = await createDocument(db, ws[w], users[w], p.doc);
    if (!r.ok) throw new Error("create failed");
    if (status) await setDocumentStatus(db, ws[w], r.id, status);
    ids[key] = r.id;
    return r.id;
  }

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    for (let i = 0; i < 2; i++) {
      await db.insert(schema.user).values({ id: `od${i}`, name: "U", email: `od${i}@example.com`, emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: `od${i}` }).returning();
      ws.push(w.id);
      users.push(`od${i}`);
    }
    // 10,000 + 18% = 11,800 each.
    await make("late30", invoice("Late 30", "2026-11-28", "10000"), "sent"); // 30 days overdue
    await make("late5", invoice("Late 5", "2026-12-23", "10000"), "sent"); // 5 days overdue
    await make("today", invoice("Today", TODAY, "10000"), "sent"); // due today: not overdue
    await make("soon", invoice("Soon", "2027-01-05", "10000"), "sent"); // due in 8 days
    await make("nodue", invoice("No due", null, "10000"), "sent");
    await make("part", invoice("Part paid", "2026-12-01", "10000"), "sent"); // 27 days overdue, 5,000 received
    await recordPayment(db, ws[0], users[0], { documentId: ids.part, amountMinor: 500_000n, paidOn: "2026-12-10", method: "upi", note: "" });
    await make("draft", invoice("Draft", "2026-10-01", "10000")); // not sent
    await make("void", invoice("Void", "2026-10-01", "10000"), "void");
    await make("paid", invoice("Paid", "2026-10-01", "10000"), "paid");
    await make("usd", invoice("Dollar", "2026-12-01", "100", { currency: "USD", taxKind: "none" }), "sent");
    await make("quote", { type: "quotation", clientName: "Q", title: "Q", notes: "", form: form("10000") }, "sent");
    // Fully covered by an issued credit note: nothing owed.
    await make("credited", invoice("Credited", "2026-10-01", "10000"), "sent");
    await make("cn", { type: "credit_note", issueDate: "2026-11-05", invoiceId: ids.credited, clientName: "Credited", title: "CN", notes: "", form: form("10000") }, "sent");
    // Another workspace's invoice must never appear.
    await make("other", invoice("Other ws", "2026-10-01", "10000"), "sent", 1);
  });

  it("lists only Sent invoices with money owed, never drafts, cancelled, Paid, quotations or ones a credit note settled", async () => {
    const r = await unpaidInvoices(db, ws[0], TODAY);
    const inr = r.currencies.find((c) => c.currency === "INR")!;
    expect(inr.rows.map((x) => x.clientName).sort()).toEqual(["Late 30", "Late 5", "No due", "Part paid", "Soon", "Today"]);
    expect(r.totalCount).toBe(7); // six INR + one USD
    expect(JSON.stringify(r, (_, v) => (typeof v === "bigint" ? v.toString() : v))).not.toContain("Other ws");
  });

  it("orders the most overdue first, then the soonest due, then no due date", async () => {
    const inr = (await unpaidInvoices(db, ws[0], TODAY)).currencies[0];
    expect(inr.rows.map((x) => x.clientName)).toEqual(["Late 30", "Part paid", "Late 5", "Today", "Soon", "No due"]);
  });

  it("counts days exactly, and does not call an invoice due today overdue", async () => {
    const rows = Object.fromEntries((await unpaidInvoices(db, ws[0], TODAY)).currencies[0].rows.map((x) => [x.clientName, x]));
    expect(rows["Late 30"]).toMatchObject({ overdue: true, daysOverdue: 30 });
    expect(rows["Late 5"]).toMatchObject({ overdue: true, daysOverdue: 5 });
    expect(rows["Today"]).toMatchObject({ overdue: false, daysOverdue: 0, dueInDays: 0 });
    expect(rows["Soon"]).toMatchObject({ overdue: false, dueInDays: 8 });
    expect(rows["No due"]).toMatchObject({ overdue: false, dueDate: null, dueInDays: null });
  });

  it("shows the balance after payments, and adds up per currency without mixing them", async () => {
    const r = await unpaidInvoices(db, ws[0], TODAY);
    const inr = r.currencies[0];
    expect(inr.currency).toBe("INR");
    expect(inr.rows.find((x) => x.clientName === "Part paid")!.balanceMinor).toBe(680_000n); // 11,800 less 5,000
    expect(inr.outstanding).toBe(5n * 1_180_000n + 680_000n);
    expect(inr.overdue).toBe(2n * 1_180_000n + 680_000n); // Late 30, Late 5, Part paid
    expect(inr.overdueCount).toBe(3);
    const usd = r.currencies[1];
    expect(usd).toMatchObject({ currency: "USD", outstanding: 10_000n, overdue: 10_000n, overdueCount: 1 });
    expect(r.overdueCount).toBe(4);
  });

  it("shows when the last reminder was accepted, ignoring failed ones and document emails", async () => {
    const id = ids.late30;
    await db.insert(schema.documentEmails).values([
      { workspaceId: ws[0], documentId: id, kind: "document", toEmail: "a@b.com", status: "sent", createdAt: new Date("2026-12-27T10:00:00Z") },
      { workspaceId: ws[0], documentId: id, kind: "reminder", toEmail: "a@b.com", status: "failed", createdAt: new Date("2026-12-26T10:00:00Z") },
      { workspaceId: ws[0], documentId: id, kind: "reminder", toEmail: "a@b.com", status: "sent", createdAt: new Date("2026-12-20T10:00:00Z") },
      { workspaceId: ws[0], documentId: id, kind: "reminder", toEmail: "a@b.com", status: "sent", createdAt: new Date("2026-12-22T10:00:00Z") },
    ]);
    const rows = Object.fromEntries((await unpaidInvoices(db, ws[0], TODAY)).currencies[0].rows.map((x) => [x.clientName, x]));
    expect(rows["Late 30"].lastReminderAt?.toISOString()).toBe("2026-12-22T10:00:00.000Z");
    expect(rows["Late 5"].lastReminderAt).toBeNull();
  });

  it("is empty for a workspace with nothing owed", async () => {
    await db.insert(schema.user).values({ id: "od9", name: "U", email: "od9@example.com", emailVerified: true });
    const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: "od9" }).returning();
    expect(await unpaidInvoices(db, w.id, TODAY)).toMatchObject({ currencies: [], totalCount: 0, overdueCount: 0 });
  });
});
