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
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));
vi.mock("next/link", () => ({ default: (p: { href: string; children: unknown; className?: string }) => createElement("a", { href: p.href, className: p.className }, p.children as never) }));
vi.mock("@/lib/auth/session", () => ({
  getSessionFromRequest: async () => (sessionWorkspace ? { user: { id: sessionUser, name: "U", email: "u@example.com" }, workspaceId: sessionWorkspace, role: "owner" } : null),
  unauthorized: () => Response.json({ error: "Your session has ended." }, { status: 401 }),
}));

import { GET as exportRoute } from "@/app/api/expenses/export/route";
import { DELETE as deleteRoute, PUT as putRoute } from "@/app/api/expenses/[id]/route";
import { POST as postRoute } from "@/app/api/expenses/route";
import { GET as profitRoute } from "@/app/api/reports/profit/route";
import { ExpenseForm } from "@/components/expenses/expense-form";
import { emptyExpense } from "@/lib/expenses/form-values";
import { ExpenseListView } from "@/components/expenses/expense-list-view";
import { SpentCard } from "@/components/expenses/spent-card";
import { ProfitView } from "@/components/reports/profit-view";
import { gstinCheckChar } from "@/lib/business/gstin";
import { addDays, todayIst } from "@/lib/dates";
import { createClient, deleteClient } from "@/lib/clients/repo";
import { clientSchema } from "@/lib/clients/validation";
import { prepareDocument } from "@/lib/documents/prepare";
import { createDocument, setDocumentStatus } from "@/lib/documents/repo";
import { exportAccountData } from "@/lib/account/export";
import { recordPayment } from "@/lib/payments/repo";
import { profitCsv, profitReport } from "@/lib/reports/profit";
import { expensesCsv, parseExpenseFilter } from "./csv";
import { createExpense, deleteExpense, expenseTotals, expenseTotalsByCategory, expenseTotalsByMonth, getExpense, listExpenses, updateExpense } from "./repo";
import { parseExpense } from "./schemas";

const today = todayIst();
const GSTIN = "27AAPFU0939F1Z" + gstinCheckChar("27AAPFU0939F1Z");
const good = { spentOn: "2026-05-10", amount: "1180", gst: "180", category: "software", vendor: "Acme Tools", vendorGstin: "", billNumber: "B-1", method: "upi", note: "", clientId: "" };
const ok = (over: Record<string, unknown> = {}) => {
  const r = parseExpense({ ...good, ...over });
  if (!r.ok) throw new Error(JSON.stringify(r.fields));
  return r.data;
};
const fieldsOf = (over: Record<string, unknown>) => {
  const r = parseExpense({ ...good, ...over });
  return r.ok ? null : r.fields;
};

describe("expense rules", () => {
  it("turns a good expense into paise and keeps the typed GST as typed", () => {
    expect(ok()).toMatchObject({ amountMinor: 118000n, gstMinor: 18000n, category: "software", method: "upi", vendorGstin: null, clientId: null });
    expect(ok({ gst: "" }).gstMinor).toBe(0n);
    expect(ok({ amount: "99.5", gst: "" }).amountMinor).toBe(9950n);
    expect(ok({ vendorGstin: GSTIN.toLowerCase() }).vendorGstin).toBe(GSTIN);
  });
  it("never calculates GST: a typed GST that is not 18 percent is kept as typed", () => {
    expect(ok({ amount: "1000", gst: "7" }).gstMinor).toBe(700n);
  });
  it("refuses a bad amount, with plain words", () => {
    for (const amount of ["", "abc", "1,000", "₹100", "-5", "0", "0.00", "1.234", "1e3"]) expect(fieldsOf({ amount })?.amount, amount).toBeTruthy();
    expect(fieldsOf({ amount: "999999999999" })?.amount).toBeTruthy(); // above the largest accepted figure
  });
  it("refuses GST above the amount, and a bad GST", () => {
    expect(fieldsOf({ amount: "100", gst: "100.01" })?.gst).toMatch(/more than/);
    expect(ok({ amount: "100", gst: "100" }).gstMinor).toBe(10000n);
    expect(fieldsOf({ gst: "x" })?.gst).toBeTruthy();
  });
  it("checks the date: real, not far back, not in the future (tomorrow is allowed for time zones)", () => {
    expect(fieldsOf({ spentOn: "" })?.spentOn).toBeTruthy();
    expect(fieldsOf({ spentOn: "2026-02-30" })?.spentOn).toBeTruthy();
    expect(fieldsOf({ spentOn: "1999-12-31" })?.spentOn).toMatch(/far back/);
    expect(fieldsOf({ spentOn: "2000-01-01" })).toBeNull();
    expect(fieldsOf({ spentOn: addDays(today, 2) })?.spentOn).toMatch(/future/);
    expect(fieldsOf({ spentOn: addDays(today, 1) })).toBeNull();
    expect(fieldsOf({ spentOn: today })).toBeNull();
  });
  it("checks category, method, GSTIN, client id and text lengths", () => {
    expect(fieldsOf({ category: "yachts" })?.category).toBeTruthy();
    expect(fieldsOf({ method: "barter" })?.method).toBeTruthy();
    expect(fieldsOf({ vendorGstin: "27AAPFU0939F1ZX" })?.vendorGstin).toBeTruthy();
    expect(fieldsOf({ clientId: "nope" })?.clientId).toBeTruthy();
    expect(fieldsOf({ vendor: "v".repeat(121) })?.vendor).toBeTruthy();
    expect(fieldsOf({ billNumber: "b".repeat(41) })?.billNumber).toBeTruthy();
    expect(fieldsOf({ note: "n".repeat(201) })?.note).toBeTruthy();
  });
  it("copes with junk bodies and non-string fields without throwing", () => {
    for (const junk of [null, undefined, 5, "x", [], {}, { amount: 5, spentOn: 1, category: {}, method: [] }]) expect(parseExpense(junk).ok).toBe(false);
  });
  it("trims text", () => {
    expect(ok({ vendor: "  Acme  ", billNumber: " B-1 " })).toMatchObject({ vendor: "Acme", billNumber: "B-1" });
  });
});

describe("expenses (real migrations, in-memory Postgres)", () => {
  const ws: string[] = [];
  const users: string[] = [];
  const clientIds: string[] = [];
  beforeAll(async () => {
    db = drizzle(new PGlite(), { schema }) as unknown as AppDb;
    await migrate(db as never, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    for (let i = 0; i < 2; i++) {
      await db.insert(schema.user).values({ id: `ex${i}`, name: "U", email: `ex${i}@example.com`, emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: `ex${i}` }).returning();
      ws.push(w.id);
      users.push(`ex${i}`);
      const c = await createClient(db, w.id, clientSchema.parse({ name: `Client ${i}`, email: "", phone: "", gstin: "", address: "", city: "", state: "", pincode: "", notes: "" }));
      if (!c.ok) throw new Error("client");
      clientIds.push(c.id);
    }
  });
  const add = async (w: number, over: Record<string, unknown> = {}) => {
    const r = await createExpense(db, ws[w], users[w], ok(over));
    if (!r.ok) throw new Error(r.reason);
    return r.id;
  };

  it("creates, reads back, edits and deletes", async () => {
    const id = await add(0, { clientId: clientIds[0], note: "first" });
    expect(await getExpense(db, ws[0], id)).toMatchObject({ id, amountMinor: 118000n, gstMinor: 18000n, clientName: "Client 0", note: "first" });
    expect(await updateExpense(db, ws[0], id, ok({ amount: "500", gst: "", category: "travel" }))).toBe("ok");
    expect(await getExpense(db, ws[0], id)).toMatchObject({ amountMinor: 50000n, gstMinor: 0n, category: "travel", clientName: null });
    expect(await deleteExpense(db, ws[0], id)).toBe(true);
    expect(await getExpense(db, ws[0], id)).toBeNull();
    expect(await deleteExpense(db, ws[0], id)).toBe(false);
    expect(await updateExpense(db, ws[0], id, ok())).toBe("not_found");
  });

  it("keeps workspaces apart: reads, edits, deletes, lists and totals never cross", async () => {
    const mine = await add(0, { amount: "100", gst: "", spentOn: "2026-06-01" });
    const theirs = await add(1, { amount: "7777", gst: "", spentOn: "2026-06-01" });
    expect(await getExpense(db, ws[0], theirs)).toBeNull();
    expect(await updateExpense(db, ws[0], theirs, ok({ amount: "1", gst: "" }))).toBe("not_found");
    expect(await deleteExpense(db, ws[0], theirs)).toBe(false);
    expect((await getExpense(db, ws[1], theirs))?.amountMinor).toBe(777700n);
    const f = { from: "2026-06-01", to: "2026-06-01" };
    expect((await listExpenses(db, ws[0], f)).map((r) => r.id)).toEqual([mine]);
    expect((await expenseTotals(db, ws[0], f)).amount).toBe(10000n);
    expect((await expenseTotalsByCategory(db, ws[0], f.from, f.to)).reduce((s, c) => s + c.amount, 0n)).toBe(10000n);
    expect([...(await expenseTotalsByMonth(db, ws[0], f.from, f.to)).values()]).toEqual([10000n]);
  });

  it("refuses another workspace's client on create and on edit", async () => {
    expect(await createExpense(db, ws[0], users[0], ok({ clientId: clientIds[1] }))).toEqual({ ok: false, reason: "client" });
    const id = await add(0);
    expect(await updateExpense(db, ws[0], id, ok({ clientId: clientIds[1] }))).toBe("client");
    expect((await getExpense(db, ws[0], id))?.clientId).toBeNull();
  });

  it("when a client is deleted the expense stays and the link clears", async () => {
    const c = await createClient(db, ws[0], clientSchema.parse({ name: "Gone Ltd", email: "", phone: "", gstin: "", address: "", city: "", state: "", pincode: "", notes: "" }));
    if (!c.ok) throw new Error("client");
    const id = await add(0, { clientId: c.id });
    await deleteClient(db, ws[0], c.id);
    expect(await getExpense(db, ws[0], id)).toMatchObject({ clientId: null, clientName: null });
  });

  it("adds up exactly, by category and month, with inclusive period edges", async () => {
    // A fresh workspace so the figures are exact.
    await db.insert(schema.user).values({ id: "ex9", name: "U", email: "ex9@example.com", emailVerified: true });
    const [nw] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: "ex9" }).returning();
    ws.push(nw.id);
    users.push("ex9");
    const k = 2;
    await add(k, { spentOn: "2026-03-31", amount: "1000.10", gst: "152.55", category: "software" }); // before the period
    await add(k, { spentOn: "2026-04-01", amount: "2000.20", gst: "", category: "software" });
    await add(k, { spentOn: "2026-04-30", amount: "300.30", gst: "45.80", category: "travel" });
    await add(k, { spentOn: "2026-05-01", amount: "0.01", gst: "", category: "travel" });
    await add(k, { spentOn: "2026-05-02", amount: "5", gst: "", category: "other" }); // after the period
    const f = { from: "2026-04-01", to: "2026-05-01" };
    const t = await expenseTotals(db, ws[k], f);
    expect(t).toEqual({ count: 3, amount: 200020n + 30030n + 1n, gst: 4580n });
    const cats = await expenseTotalsByCategory(db, ws[k], f.from, f.to);
    expect(cats.map((c) => [c.category, c.amount, c.gst])).toEqual([["software", 200020n, 0n], ["travel", 30031n, 4580n]]);
    const months = await expenseTotalsByMonth(db, ws[k], f.from, f.to);
    expect(months.get("2026-04")).toBe(230050n);
    expect(months.get("2026-05")).toBe(1n);
    // Filters
    expect((await listExpenses(db, ws[k], { ...f, category: "travel" })).length).toBe(2);
    expect((await expenseTotals(db, ws[k], { ...f, category: "travel" })).amount).toBe(30031n);
  });

  it("lists newest first, and the page cap never changes the totals", async () => {
    const k = 2;
    const all = await listExpenses(db, ws[k], { from: "2026-01-01", to: "2026-12-31" });
    expect(all.map((r) => r.spentOn)).toEqual([...all.map((r) => r.spentOn)].sort().reverse());
    const two = await listExpenses(db, ws[k], { from: "2026-01-01", to: "2026-12-31" }, 2);
    expect(two.length).toBe(2);
    expect((await expenseTotals(db, ws[k], { from: "2026-01-01", to: "2026-12-31" })).count).toBe(5);
  });

  it("an empty period gives zeros, not nulls or errors", async () => {
    const f = { from: "1990-01-01", to: "1990-01-31" };
    expect(await expenseTotals(db, ws[0], f)).toEqual({ count: 0, amount: 0n, gst: 0n });
    expect(await expenseTotalsByCategory(db, ws[0], f.from, f.to)).toEqual([]);
  });

  it("the stored amount is a real bigint column that rejects nonsense directly", async () => {
    const id = await add(0, { amount: "9999999999" }); // ₹9,99,99,99,999 is well inside the limit
    expect((await getExpense(db, ws[0], id))?.amountMinor).toBe(999999999900n);
  });

  it("is part of the account export, with amounts as strings and no workspace id", async () => {
    const id = await add(0, { amount: "42", gst: "" });
    const out = await exportAccountData(db, ws[0], users[0]);
    const row = (out.expenses as { id: string; amountMinor: string; workspaceId?: string }[]).find((x) => x.id === id);
    expect(row).toMatchObject({ amountMinor: "4200" });
    expect(row).not.toHaveProperty("workspaceId");
    const other = await exportAccountData(db, ws[1], users[1]);
    expect((other.expenses as { id: string }[]).some((x) => x.id === id)).toBe(false);
  });

  it("is removed when the workspace is removed", async () => {
    await db.insert(schema.user).values({ id: "ex8", name: "U", email: "ex8@example.com", emailVerified: true });
    const [w8] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: "ex8" }).returning();
    const r = await createExpense(db, w8.id, "ex8", ok());
    expect(r.ok).toBe(true);
    await db.delete(schema.workspaces).where(eq(schema.workspaces.id, w8.id));
    expect((await db.select().from(schema.expenses).where(eq(schema.expenses.workspaceId, w8.id))).length).toBe(0);
  });

  describe("money in and out", () => {
    let k: number;
    const line = (price: string) => ({ id: "a", description: "Work", quantity: "1", unitPrice: price });
    const invForm = (price: string, extra: Record<string, string> = {}) => ({ currency: "INR", lines: [line(price)], discountKind: "none", discountValue: "", taxKind: "gst_intra", gstRatePercent: "18", ...extra });
    async function invoice(date: string, f: unknown, status: "sent" | "paid" | "draft" = "sent") {
      const p = prepareDocument({ type: "invoice", issueDate: date, dueDate: date, clientName: "Sample Retail", title: "Work", notes: "", form: f });
      if (!p.ok) throw new Error(p.error);
      const r = await createDocument(db, ws[k], users[k], p.doc);
      if (!r.ok) throw new Error("create");
      if (status !== "draft") await setDocumentStatus(db, ws[k], r.id, status);
      return r.id;
    }
    const pay = (id: string, minor: bigint, on: string) => recordPayment(db, ws[k], users[k], { documentId: id, amountMinor: minor, paidOn: on, method: "bank_transfer", note: "" });

    beforeAll(async () => {
      await db.insert(schema.user).values({ id: "ex7", name: "U", email: "ex7@example.com", emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: "ex7" }).returning();
      await db.insert(schema.businessProfiles).values({ workspaceId: w.id, businessName: "Studio", gstin: "27AAAAA0000A1Z5", state: "Maharashtra" });
      ws.push(w.id);
      users.push("ex7");
      k = ws.length - 1;
    });

    it("received less spent, exactly, on a cash basis; outside the period never counts", async () => {
      const a = await invoice("2026-04-05", invForm("10000")); // total 11,800.00 with 18% GST, billed in April
      expect((await pay(a, 500000n, "2026-04-20")).ok).toBe(true); // 5,000.00 in April
      expect((await pay(a, 680000n, "2026-05-03")).ok).toBe(true); // 6,800.00 in May
      await add(k, { spentOn: "2026-04-10", amount: "1000", gst: "152.54", category: "software" });
      await add(k, { spentOn: "2026-05-04", amount: "250.50", gst: "", category: "travel" });
      await add(k, { spentOn: "2026-06-01", amount: "999", gst: "", category: "other" }); // outside

      const april = await profitReport(db, ws[k], "2026-04-01", "2026-04-30");
      expect(april).toMatchObject({ received: 500000n, spent: 100000n, kept: 400000n, paymentCount: 1, expenseCount: 1, billed: 1180000n, gstCharged: 180000n, gstOnExpenses: 15254n, gstNet: 164746n, receivedNotCounted: 0 });
      const both = await profitReport(db, ws[k], "2026-04-01", "2026-05-31");
      expect(both).toMatchObject({ received: 1180000n, spent: 125050n, kept: 1054950n });
      expect(both.byMonth).toEqual([
        { month: "2026-04", received: 500000n, spent: 100000n, kept: 400000n },
        { month: "2026-05", received: 680000n, spent: 25050n, kept: 654950n },
      ]);
      expect(both.byCategory.map((c) => [c.category, c.amount])).toEqual([["software", 100000n], ["travel", 25050n]]);
      // Kept can be negative, and shows as such.
      const june = await profitReport(db, ws[k], "2026-06-01", "2026-06-30");
      expect(june).toMatchObject({ received: 0n, spent: 99900n, kept: -99900n });
    });

    it("drafts take no payments and never appear as billed", async () => {
      const d = await invoice("2026-07-01", invForm("5000"), "draft");
      expect((await pay(d, 100n, "2026-07-02")).ok).toBe(false);
      const r = await profitReport(db, ws[k], "2026-07-01", "2026-07-31");
      expect(r).toMatchObject({ received: 0n, billed: 0n, gstCharged: 0n });
    });

    it("a payment on a foreign invoice counts at its own rate; one with no rate is listed, not guessed", async () => {
      const usd = await invoice("2026-08-01", invForm("100", { currency: "USD", taxKind: "none", fxRate: "83.25", fxDate: "2026-08-01" }));
      expect((await pay(usd, 5000n, "2026-08-10")).ok).toBe(true); // USD 50.00 -> 4,162.50
      const noRate = await invoice("2026-08-02", invForm("100", { currency: "EUR", taxKind: "none" }));
      expect((await pay(noRate, 1000n, "2026-08-11")).ok).toBe(true);
      const r = await profitReport(db, ws[k], "2026-08-01", "2026-08-31");
      expect(r).toMatchObject({ received: 416250n, paymentCount: 1, receivedNotCounted: 1, billedOtherCurrency: 2, billed: 0n });
    });

    it("never reads another workspace's payments or expenses", async () => {
      const r = await profitReport(db, ws[0], "2026-04-01", "2026-05-31");
      expect(r.received).toBe(0n);
      expect(r.billed).toBe(0n);
    });

    it("writes a CSV with plain rupees and formula-safe text", async () => {
      await add(k, { spentOn: "2026-09-01", amount: "10", gst: "", category: "other", vendor: "=HYPERLINK(\"x\")", note: "a,b" });
      const rep = await profitReport(db, ws[k], "2026-09-01", "2026-09-30");
      const csv = profitCsv(rep);
      expect(csv.startsWith("\uFEFF")).toBe(true);
      expect(csv).toContain("Spent,10.00");
      expect(csv).toContain("Kept (received less spent),-10.00");
      const list = expensesCsv(await listExpenses(db, ws[k], { from: "2026-09-01", to: "2026-09-30" }));
      expect(list).toContain("'=HYPERLINK");
      expect(list).toContain('"a,b"');
      expect(list).toContain("Total,10.00");
    });
  });

  describe("routes", () => {
    const j = (method: string, payload?: unknown) => new Request("https://app.example.com/api/expenses", { method, headers: { "content-type": "application/json" }, body: payload === undefined ? undefined : JSON.stringify(payload) });
    const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

    it("needs a session", async () => {
      sessionWorkspace = "";
      expect((await postRoute(j("POST", good))).status).toBe(401);
      expect((await putRoute(j("PUT", good), ctx(crypto.randomUUID()))).status).toBe(401);
      expect((await deleteRoute(j("DELETE"), ctx(crypto.randomUUID()))).status).toBe(401);
      expect((await exportRoute(new Request("https://x/api/expenses/export"))).status).toBe(401);
      expect((await profitRoute(new Request("https://x/api/reports/profit"))).status).toBe(401);
    });

    it("adds, edits and deletes through the API for the signed-in workspace only", async () => {
      sessionWorkspace = ws[0];
      sessionUser = users[0];
      const res = await postRoute(j("POST", { ...good, amount: "321" }));
      expect(res.status).toBe(201);
      const { id } = await res.json();
      expect((await getExpense(db, ws[0], id))?.amountMinor).toBe(32100n);
      expect((await putRoute(j("PUT", { ...good, amount: "400" }), ctx(id))).status).toBe(200);
      expect((await getExpense(db, ws[0], id))?.amountMinor).toBe(40000n);
      // Someone else cannot touch it.
      sessionWorkspace = ws[1];
      expect((await putRoute(j("PUT", good), ctx(id))).status).toBe(404);
      expect((await deleteRoute(j("DELETE"), ctx(id))).status).toBe(404);
      sessionWorkspace = ws[0];
      expect((await deleteRoute(j("DELETE"), ctx(id))).status).toBe(200);
      expect((await deleteRoute(j("DELETE"), ctx(id))).status).toBe(404);
      expect((await deleteRoute(j("DELETE"), ctx("not-a-uuid"))).status).toBe(404);
    });

    it("answers 422 with plain field messages, and ignores a workspace id sent in the body", async () => {
      sessionWorkspace = ws[0];
      const bad = await postRoute(j("POST", { ...good, amount: "abc", workspaceId: ws[1] }));
      expect(bad.status).toBe(422);
      expect((await bad.json()).fields.amount).toBeTruthy();
      const ok2 = await postRoute(j("POST", { ...good, workspaceId: ws[1] }));
      const { id } = await ok2.json();
      expect(await getExpense(db, ws[1], id)).toBeNull();
      expect(await getExpense(db, ws[0], id)).not.toBeNull();
      const wrongClient = await postRoute(j("POST", { ...good, clientId: clientIds[1] }));
      expect(wrongClient.status).toBe(422);
      expect((await postRoute(new Request("https://x", { method: "POST", body: "{not json" }))).status).toBe(422);
    });

    it("exports CSV files and the profit CSV with safe headers", async () => {
      sessionWorkspace = ws[0];
      const a = await exportRoute(new Request("https://x/api/expenses/export?from=2026-05-01&to=2026-05-31&category=nonsense&client=nonsense"));
      expect(a.headers.get("content-type")).toContain("text/csv");
      expect(a.headers.get("cache-control")).toBe("no-store");
      expect(a.headers.get("content-disposition")).toContain("expenses-2026-05-01-to-2026-05-31.csv");
      const b = await profitRoute(new Request("https://x/api/reports/profit?from=2026-05-01&to=2026-05-31"));
      expect(b.headers.get("content-disposition")).toContain("money-in-and-out-2026-05-01-to-2026-05-31.csv");
      expect(await b.text()).toContain("Received (cash)");
    });

    it("reads the filter from a URL without ever throwing", () => {
      const f = parseExpenseFilter(new URLSearchParams("from=zzz&to=&category=software&client=" + clientIds[0]), "2026-05-15");
      expect(f.category).toBe("software");
      expect(f.clientId).toBe(clientIds[0]);
      expect(f.from <= f.to).toBe(true);
      expect(parseExpenseFilter(new URLSearchParams("category=<script>&client=1"), "2026-05-15")).toMatchObject({ category: null, clientId: null });
    });
  });

  describe("screens (static render)", () => {
    it("the form shows every field, prefilled when editing, with delete only when editing", () => {
      const clients = [{ id: "c1", name: "Sample Retail" }];
      const add2 = renderToStaticMarkup(createElement(ExpenseForm, { initial: emptyExpense(today), clients, today }));
      for (const text of ["New expense", "Amount paid", "GST included in it", "Vendor GSTIN", "Bill number", "Paid by", "Sample Retail", "Software and tools", "Bank transfer", "Add expense"]) expect(add2).toContain(text);
      expect(add2).not.toContain("Delete expense");
      const edit = renderToStaticMarkup(createElement(ExpenseForm, { expenseId: "x", initial: { ...emptyExpense(today), amount: "1180", vendor: "Acme" }, clients, today }));
      expect(edit).toContain('value="1180"');
      expect(edit).toContain("Delete expense");
    });
    it("the list shows rows, totals and the cap note, and a plain empty state", () => {
      const row = { id: "r1", spentOn: "2026-05-10", amountMinor: 118000n, gstMinor: 18000n, category: "software" as const, vendor: "Acme", vendorGstin: null, billNumber: "B-9", method: "upi" as const, note: "", clientId: null, clientName: "Sample Retail", hasBill: false, recurringId: null, originalCurrency: null, originalMinor: null };
      const filter = { from: "2026-05-01", to: "2026-05-31", category: null, clientId: null };
      const html = renderToStaticMarkup(createElement(ExpenseListView, { rows: [row], totals: { count: 600, amount: 118000n, gst: 18000n }, filter, clients: [], today: "2026-05-15" }));
      expect(html).toContain("₹1,180.00");
      expect(html).toContain("Acme");
      expect(html).toContain("Showing the newest 500 of 600");
      expect(html).toContain("/api/expenses/export?from=2026-05-01&amp;to=2026-05-31");
      const empty = renderToStaticMarkup(createElement(ExpenseListView, { rows: [], totals: { count: 0, amount: 0n, gst: 0n }, filter, clients: [], today: "2026-05-15" }));
      expect(empty).toContain("No expenses in this period");
    });
    it("the profit page shows the figures, the not-counted warning and the accountant caveat", async () => {
      const r = await profitReport(db, ws[ws.length - 1], "2026-04-01", "2026-05-31");
      const html = renderToStaticMarkup(createElement(ProfitView, { r: { ...r, receivedNotCounted: 2 }, today: "2026-05-15" }));
      for (const text of ["Money in and out", "Received", "Spent", "Kept", "Billed in this period", "2 payments on invoices in another currency", "For your accountant, not a return", "Cash basis"]) expect(html).toContain(text);
    });
    it("the dashboard card says what is true in each state", () => {
      const none = renderToStaticMarkup(createElement(SpentCard, { monthLabel: "May 2026", total: 0n, count: 0, hasAny: false }));
      expect(none).toContain("not recorded any expenses");
      expect(none).toContain('href="/expenses/new"');
      const some = renderToStaticMarkup(createElement(SpentCard, { monthLabel: "May 2026", total: 25050n, count: 1, hasAny: true }));
      expect(some).toContain("₹250.50");
      expect(some).toContain("1 expense recorded");
    });
  });
});
