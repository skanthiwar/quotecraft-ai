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
let sessionRole = "owner";
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));
vi.mock("next/link", () => ({ default: (p: { href: string; children: unknown; className?: string }) => createElement("a", { href: p.href, className: p.className }, p.children as never) }));
vi.mock("@/lib/auth/session", () => ({
  getSessionFromRequest: async () => (sessionWorkspace ? { user: { id: sessionUser, name: "U", email: "u@example.com" }, workspaceId: sessionWorkspace, role: sessionRole } : null),
  unauthorized: () => Response.json({ error: "Your session has ended." }, { status: 401 }),
}));

import { GET as billGet, POST as billPost, DELETE as billDelete } from "@/app/api/expenses/[id]/bill/route";
import { POST as recurringPost } from "@/app/api/expenses/recurring/route";
import { PUT as recurringPut, DELETE as recurringDelete } from "@/app/api/expenses/recurring/[id]/route";
import { POST as addRoute } from "@/app/api/expenses/recurring/[id]/add/route";
import { POST as skipRoute } from "@/app/api/expenses/recurring/[id]/skip/route";
import { BillBox } from "@/components/expenses/bill-box";
import { ExpenseForm } from "@/components/expenses/expense-form";
import { emptyExpense } from "@/lib/expenses/form-values";
import { ExpenseListView } from "@/components/expenses/expense-list-view";
import { RecurringDueCard } from "@/components/expenses/recurring-due-card";
import { RecurringManager } from "@/components/expenses/recurring-manager";
import { exportAccountData } from "@/lib/account/export";
import { createClient } from "@/lib/clients/repo";
import { clientSchema } from "@/lib/clients/validation";
import { MAX_BILL_BYTES, WORKSPACE_BILL_QUOTA_BYTES, checkBill, cleanBillName, fitWithin, sniffBill } from "./bill";
import { billUsage, getBill, getBillInfo, removeBill, saveBill } from "./bills";
import { expensesCsv } from "./csv";
import { MAX_EXPENSE_SCHEDULES, addDue, createSchedule, deleteSchedule, listDue, listSchedules, parseSchedulePlan, skipDue, updateSchedule } from "./recurring";
import { createExpense, getExpense, listExpenses } from "./repo";
import { parseExpense, parseExpenseTemplate } from "./schemas";

// ---- sample files, built from their real first bytes
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 2)]);
const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(40, 3)]);

const good = { spentOn: "2026-05-10", amount: "1180", gst: "180", category: "software", vendor: "Acme", vendorGstin: "", billNumber: "B-1", method: "upi", note: "", clientId: "" };
const ok = (over: Record<string, unknown> = {}) => {
  const r = parseExpense({ ...good, ...over });
  if (!r.ok) throw new Error(JSON.stringify(r.fields));
  return r.data;
};
const tplOf = (over: Record<string, unknown> = {}) => {
  const r = parseExpenseTemplate({ ...good, ...over });
  if (!r.ok) throw new Error(JSON.stringify(r.fields));
  return r.data;
};
const planOf = (over: Record<string, unknown> = {}, today = "2026-06-15") => {
  const r = parseSchedulePlan({ frequency: "monthly", startDate: "2026-01-31", endDate: "", ...over }, today);
  if (!r.ok) throw new Error(JSON.stringify(r.fields));
  return r.plan;
};

describe("bill rules", () => {
  it("reads the type from the first bytes, never from a name", () => {
    expect(sniffBill(PNG)).toBe("image/png");
    expect(sniffBill(JPG)).toBe("image/jpeg");
    expect(sniffBill(PDF)).toBe("application/pdf");
    for (const bad of ["<svg xmlns='http://www.w3.org/2000/svg'></svg>", "<html><script>alert(1)</script></html>", "GIF89a....", "RIFF....WEBPVP8 ", "just text"]) {
      expect(sniffBill(Buffer.from(bad))).toBeNull();
    }
    expect(sniffBill(new Uint8Array(0))).toBeNull();
  });
  it("checks size on the edge", () => {
    expect(checkBill(new Uint8Array(0))).toMatchObject({ ok: false });
    const atLimit = Buffer.concat([JPG, Buffer.alloc(MAX_BILL_BYTES - JPG.length)]);
    expect(atLimit.length).toBe(MAX_BILL_BYTES);
    expect(checkBill(atLimit)).toEqual({ ok: true, mime: "image/jpeg" });
    expect(checkBill(Buffer.concat([atLimit, Buffer.from([0])]))).toMatchObject({ ok: false, error: expect.stringContaining("1 MB") });
    expect(checkBill(Buffer.from("not a bill"))).toMatchObject({ ok: false, error: expect.stringContaining("JPG") });
  });
  it("cleans a file name and fits a picture without ever enlarging it", () => {
    expect(cleanBillName("C:\\Users\\me\\bills\\inv<1>.pdf")).toBe("inv1.pdf");
    expect(cleanBillName("../../etc/passwd")).toBe("passwd");
    expect(cleanBillName("a\u0000b\nc.png")).toBe("abc.png");
    expect(cleanBillName("x".repeat(300)).length).toBe(80);
    expect(cleanBillName(42)).toBe("");
    expect(fitWithin(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 });
    expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(0, 0, 1600)).toEqual({ width: 1, height: 1 });
  });
});

describe("the bill's own currency (reference only)", () => {
  it("is saved as typed, in that currency's minor units, and never touches the rupee amount", () => {
    const d = ok({ originalCurrency: "usd", originalAmount: "24.50" });
    expect(d).toMatchObject({ originalCurrency: "USD", originalMinor: 2450n, amountMinor: 118000n });
    expect(ok().originalCurrency).toBeNull();
    expect(ok().originalMinor).toBeNull();
  });
  it("needs both or neither, refuses rupees, unknown codes, bad decimals and zero", () => {
    const f = (over: Record<string, unknown>) => {
      const r = parseExpense({ ...good, ...over });
      return r.ok ? null : r.fields;
    };
    expect(f({ originalCurrency: "USD", originalAmount: "" })?.originalAmount).toBeTruthy();
    expect(f({ originalCurrency: "", originalAmount: "24" })?.originalCurrency).toBeTruthy();
    expect(f({ originalCurrency: "INR", originalAmount: "24" })?.originalCurrency).toContain("rupees");
    expect(f({ originalCurrency: "XYZ", originalAmount: "24" })?.originalCurrency).toBeTruthy();
    expect(f({ originalCurrency: "USD", originalAmount: "24.999" })?.originalAmount).toBeTruthy();
    expect(f({ originalCurrency: "USD", originalAmount: "0" })?.originalAmount).toBeTruthy();
    expect(f({ originalCurrency: "USD", originalAmount: "$24" })?.originalAmount).toBeTruthy();
  });
});

describe("repeat schedule rules", () => {
  it("a template needs the same fields as an expense but no date, bill number or foreign amount", () => {
    const t = tplOf({ originalCurrency: "USD", originalAmount: "5", billNumber: "zzz", spentOn: "nonsense" });
    expect(t).toMatchObject({ amountMinor: 118000n, gstMinor: 18000n, category: "software", vendor: "Acme", method: "upi" });
    expect("spentOn" in t).toBe(false);
    expect("billNumber" in t).toBe(false);
    expect(parseExpenseTemplate({ ...good, amount: "abc" })).toMatchObject({ ok: false });
    expect(parseExpenseTemplate({ ...good, gst: "9999999" })).toMatchObject({ ok: false });
  });
  it("checks frequency and dates", () => {
    const bad = (over: Record<string, unknown>) => {
      const r = parseSchedulePlan({ frequency: "monthly", startDate: "2026-01-31", endDate: "", ...over }, "2026-06-15");
      return r.ok ? null : r.fields;
    };
    expect(bad({ frequency: "weekly" })?.frequency).toBeTruthy();
    expect(bad({ startDate: "nope" })?.startDate).toBeTruthy();
    expect(bad({ startDate: "1999-01-01" })?.startDate).toBeTruthy();
    expect(bad({ startDate: "2027-12-01" })?.startDate).toBeTruthy();
    expect(bad({ endDate: "2026-01-01" })?.endDate).toBeTruthy();
    expect(bad({ endDate: "soon" })?.endDate).toBeTruthy();
    expect(planOf({ startDate: "2026-06-20" }).startDate).toBe("2026-06-20");
    expect(planOf({ endDate: "2026-12-31" }).endDate).toBe("2026-12-31");
  });
});

describe("bills and repeating expenses (real migrations, in-memory Postgres)", () => {
  const ws: string[] = [];
  const users: string[] = [];
  const clientIds: string[] = [];
  beforeAll(async () => {
    db = drizzle(new PGlite(), { schema }) as unknown as AppDb;
    await migrate(db as never, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    for (let i = 0; i < 2; i++) {
      await db.insert(schema.user).values({ id: `em${i}`, name: "U", email: `em${i}@example.com`, emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: `em${i}` }).returning();
      ws.push(w.id);
      users.push(`em${i}`);
      const c = await createClient(db, w.id, clientSchema.parse({ name: `Client ${i}`, email: "", phone: "", gstin: "", address: "", city: "", state: "", pincode: "", notes: "" }));
      if (!c.ok) throw new Error("client");
      clientIds.push(c.id);
    }
  });
  const add = async (w = 0, over: Record<string, unknown> = {}) => {
    const r = await createExpense(db, ws[w], users[w], ok(over));
    if (!r.ok) throw new Error(r.reason);
    return r.id;
  };

  describe("bills", () => {
    it("keeps one bill per expense, replaces it, reads it back and removes it", async () => {
      const id = await add();
      expect(await getBillInfo(db, ws[0], id)).toBeNull();
      expect(await saveBill(db, ws[0], users[0], id, { bytes: PNG, mime: "image/png", fileName: "a.png" })).toEqual({ ok: true });
      const first = await getBill(db, ws[0], id);
      expect(first).toMatchObject({ mime: "image/png", fileName: "a.png", sizeBytes: PNG.length });
      expect(Buffer.compare(first!.data, PNG)).toBe(0);
      expect(await saveBill(db, ws[0], users[0], id, { bytes: PDF, mime: "application/pdf", fileName: "b.pdf" })).toEqual({ ok: true });
      expect(await getBillInfo(db, ws[0], id)).toMatchObject({ mime: "application/pdf", fileName: "b.pdf", sizeBytes: PDF.length });
      expect((await db.select().from(schema.expenseBills).where(eq(schema.expenseBills.expenseId, id))).length).toBe(1);
      expect((await listExpenses(db, ws[0], { from: "2026-05-01", to: "2026-05-31" })).find((r) => r.id === id)?.hasBill).toBe(true);
      expect(await removeBill(db, ws[0], id)).toBe(true);
      expect(await removeBill(db, ws[0], id)).toBe(false);
      expect((await getExpense(db, ws[0], id))?.hasBill).toBe(false);
    });
    it("keeps workspaces apart: another workspace cannot attach, read, list or remove", async () => {
      const id = await add(0);
      await saveBill(db, ws[0], users[0], id, { bytes: JPG, mime: "image/jpeg", fileName: "x.jpg" });
      expect(await saveBill(db, ws[1], users[1], id, { bytes: JPG, mime: "image/jpeg", fileName: "y.jpg" })).toEqual({ ok: false, reason: "not_found" });
      expect(await getBill(db, ws[1], id)).toBeNull();
      expect(await getBillInfo(db, ws[1], id)).toBeNull();
      expect(await removeBill(db, ws[1], id)).toBe(false);
      expect(await getBill(db, ws[0], id)).not.toBeNull();
      expect(await billUsage(db, ws[1])).toBe(0);
    });
    it("stops at the workspace quota, and a replacement frees the old space first", async () => {
      const id = await add(1);
      const big = Buffer.concat([JPG, Buffer.alloc(MAX_BILL_BYTES - JPG.length)]);
      // Pretend the workspace is nearly full: one stored bill that leaves room for less than a full-size one.
      const filler = await add(1);
      await db.insert(schema.expenseBills).values({ expenseId: filler, workspaceId: ws[1], mime: "image/png", fileName: "f.png", sizeBytes: WORKSPACE_BILL_QUOTA_BYTES - 100, data: Buffer.from([1]) });
      const refused = await saveBill(db, ws[1], users[1], id, { bytes: big, mime: "image/jpeg", fileName: "big.jpg" });
      expect(refused).toMatchObject({ ok: false, reason: "quota", message: expect.stringContaining("Remove an old bill") });
      expect(await getBillInfo(db, ws[1], id)).toBeNull();
      // Replacing the filler itself works: its own old size does not count against it.
      expect(await saveBill(db, ws[1], users[1], filler, { bytes: big, mime: "image/jpeg", fileName: "ok.jpg" })).toEqual({ ok: true });
      expect(await billUsage(db, ws[1])).toBe(MAX_BILL_BYTES);
    });
    it("deleting an expense deletes its bill", async () => {
      const id = await add(0);
      await saveBill(db, ws[0], users[0], id, { bytes: PNG, mime: "image/png", fileName: "z.png" });
      await db.delete(schema.expenses).where(eq(schema.expenses.id, id));
      expect(await getBillInfo(db, ws[0], id)).toBeNull();
    });
  });

  describe("repeating expenses", () => {
    it("lists every missed month, oldest first, and only what has fallen due", async () => {
      const id = (await createSchedule(db, ws[0], users[0], tplOf({ vendor: "Landlord", category: "rent_office", amount: "20000", gst: "" }), planOf({ startDate: "2026-01-31" }))) as { ok: true; id: string };
      expect(id.ok).toBe(true);
      const due = (await listDue(db, ws[0], "2026-04-10")).filter((d) => d.id === id.id);
      // 31 Jan, 28 Feb, 31 Mar are due by 10 April; 30 Apr is not yet.
      expect(due).toHaveLength(1);
      expect(due[0]).toMatchObject({ dueDate: "2026-01-31", moreDue: 2, vendor: "Landlord", amountMinor: 2000000n });
      expect(await listDue(db, ws[0], "2026-01-30")).toEqual([]);
      expect(await listDue(db, ws[1], "2026-04-10")).toEqual([]); // another workspace sees nothing
      await deleteSchedule(db, ws[0], id.id);
    });
    it("Add makes a real expense for the due date, keeps month-end days, and moves on", async () => {
      const s = (await createSchedule(db, ws[0], users[0], tplOf({ vendor: "Rent", amount: "20000", gst: "", billNumber: "" }), planOf({ startDate: "2026-01-31" }))) as { ok: true; id: string };
      const r = await addDue(db, ws[0], users[0], s.id, "2026-01-31", {}, "2026-03-15");
      expect(r).toMatchObject({ ok: true });
      const made = await getExpense(db, ws[0], (r as { id: string }).id);
      expect(made).toMatchObject({ spentOn: "2026-01-31", amountMinor: 2000000n, vendor: "Rent", recurringId: s.id });
      expect((await listSchedules(db, ws[0])).find((x) => x.id === s.id)?.nextDueDate).toBe("2026-02-28");
      expect(await addDue(db, ws[0], users[0], s.id, "2026-02-28", {}, "2026-03-15")).toMatchObject({ ok: true });
      expect((await listSchedules(db, ws[0])).find((x) => x.id === s.id)?.nextDueDate).toBe("2026-03-31");
      await deleteSchedule(db, ws[0], s.id);
    });
    it("the amount can be changed when adding, and is checked like any expense", async () => {
      const s = (await createSchedule(db, ws[0], users[0], tplOf({ amount: "1000", gst: "180" }), planOf({ startDate: "2026-05-01" }))) as { ok: true; id: string };
      const bad = await addDue(db, ws[0], users[0], s.id, "2026-05-01", { amount: "abc" }, "2026-05-20");
      expect(bad).toMatchObject({ ok: false, reason: "fields" });
      const tooMuchGst = await addDue(db, ws[0], users[0], s.id, "2026-05-01", { amount: "100" }, "2026-05-20");
      expect(tooMuchGst).toMatchObject({ ok: false, reason: "fields", fields: { gst: expect.any(String) } });
      // Nothing was added and the date is still pending.
      expect((await listSchedules(db, ws[0])).find((x) => x.id === s.id)?.nextDueDate).toBe("2026-05-01");
      const good2 = await addDue(db, ws[0], users[0], s.id, "2026-05-01", { amount: "1234.50", gst: "" }, "2026-05-20");
      expect(good2).toMatchObject({ ok: true });
      expect(await getExpense(db, ws[0], (good2 as { id: string }).id)).toMatchObject({ amountMinor: 123450n, gstMinor: 0n });
      await deleteSchedule(db, ws[0], s.id);
    });
    it("adding the same date twice, even at the same moment, makes exactly one expense", async () => {
      const s = (await createSchedule(db, ws[0], users[0], tplOf({ amount: "500", gst: "" }), planOf({ startDate: "2026-02-10" }))) as { ok: true; id: string };
      const results = await Promise.all([1, 2, 3].map(() => addDue(db, ws[0], users[0], s.id, "2026-02-10", {}, "2026-02-20")));
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect(results.filter((r) => !r.ok && r.reason === "stale")).toHaveLength(2);
      const made = await db.select().from(schema.expenses).where(eq(schema.expenses.recurringId, s.id));
      expect(made).toHaveLength(1);
      // The database itself also refuses a second expense for the same schedule and date.
      await expect(db.insert(schema.expenses).values({ workspaceId: ws[0], ...ok(), recurringId: s.id, recurringFor: "2026-02-10" })).rejects.toThrow();
      await deleteSchedule(db, ws[0], s.id);
    });
    it("only the oldest date can be handled; future dates, wrong dates and paused schedules are refused", async () => {
      const s = (await createSchedule(db, ws[0], users[0], tplOf({ amount: "500", gst: "" }), planOf({ startDate: "2026-01-10" }))) as { ok: true; id: string };
      expect(await addDue(db, ws[0], users[0], s.id, "2026-02-10", {}, "2026-03-20")).toMatchObject({ ok: false, reason: "stale" }); // not the oldest
      expect(await skipDue(db, ws[0], users[0], s.id, "2026-01-10", "2026-01-05")).toMatchObject({ ok: false, reason: "stale" }); // not due yet
      expect(await skipDue(db, ws[0], users[0], s.id, "2026-01-10", "2026-01-10")).toMatchObject({ ok: true }); // skip: nothing added
      expect(await db.select().from(schema.expenses).where(eq(schema.expenses.recurringId, s.id))).toHaveLength(0);
      expect((await listSchedules(db, ws[0])).find((x) => x.id === s.id)?.nextDueDate).toBe("2026-02-10");
      expect(await skipDue(db, ws[0], users[0], s.id, "2026-01-10", "2026-03-20")).toMatchObject({ ok: false, reason: "stale" }); // already handled
      await updateSchedule(db, ws[0], s.id, tplOf({ amount: "500", gst: "" }), planOf({ startDate: "2026-01-10" }), false);
      expect(await listDue(db, ws[0], "2026-03-20")).toEqual([]); // paused: nothing listed
      expect(await addDue(db, ws[0], users[0], s.id, "2026-02-10", {}, "2026-03-20")).toMatchObject({ ok: false, reason: "stale" });
      await deleteSchedule(db, ws[0], s.id);
    });
    it("stops at the end date", async () => {
      const s = (await createSchedule(db, ws[0], users[0], tplOf({ amount: "500", gst: "" }), planOf({ startDate: "2026-01-10", endDate: "2026-02-15" }))) as { ok: true; id: string };
      const due = (await listDue(db, ws[0], "2026-06-01")).find((d) => d.id === s.id)!;
      expect(due.dueDate).toBe("2026-01-10");
      expect(due.moreDue).toBe(1); // 10 Feb is the last
      await addDue(db, ws[0], users[0], s.id, "2026-01-10", {}, "2026-06-01");
      await addDue(db, ws[0], users[0], s.id, "2026-02-10", {}, "2026-06-01");
      expect((await listDue(db, ws[0], "2026-06-01")).find((d) => d.id === s.id)).toBeUndefined();
      expect(await addDue(db, ws[0], users[0], s.id, "2026-03-10", {}, "2026-06-01")).toMatchObject({ ok: false, reason: "stale" });
      await deleteSchedule(db, ws[0], s.id);
    });
    it("lists at most 12 due dates of one schedule at a time", async () => {
      const s = (await createSchedule(db, ws[0], users[0], tplOf({ amount: "500", gst: "" }), planOf({ startDate: "2020-01-10" }, "2026-06-15"))) as { ok: true; id: string };
      const due = (await listDue(db, ws[0], "2026-06-15")).find((d) => d.id === s.id)!;
      expect(due.dueDate).toBe("2020-01-10");
      expect(due.moreDue).toBe(11);
      await deleteSchedule(db, ws[0], s.id);
    });
    it("changing the pattern never brings back dates that were already handled", async () => {
      const s = (await createSchedule(db, ws[0], users[0], tplOf({ amount: "500", gst: "" }), planOf({ startDate: "2026-01-10" }))) as { ok: true; id: string };
      await skipDue(db, ws[0], users[0], s.id, "2026-01-10", "2026-03-01");
      await skipDue(db, ws[0], users[0], s.id, "2026-02-10", "2026-03-01"); // next is 10 Mar
      // Start moved earlier: the pointer stays at 10 Mar.
      await updateSchedule(db, ws[0], s.id, tplOf({ amount: "600", gst: "" }), planOf({ startDate: "2025-06-10" }), true);
      expect((await listSchedules(db, ws[0])).find((x) => x.id === s.id)).toMatchObject({ nextDueDate: "2026-03-10", amountMinor: 60000n });
      // Moved later than the pointer: it jumps to the new start.
      await updateSchedule(db, ws[0], s.id, tplOf({ amount: "600", gst: "" }), planOf({ startDate: "2026-05-01" }), true);
      expect((await listSchedules(db, ws[0])).find((x) => x.id === s.id)?.nextDueDate).toBe("2026-05-01");
      await deleteSchedule(db, ws[0], s.id);
    });
    it("deleting a schedule keeps the expenses it already made", async () => {
      const s = (await createSchedule(db, ws[0], users[0], tplOf({ amount: "500", gst: "" }), planOf({ startDate: "2026-02-10" }))) as { ok: true; id: string };
      const r = (await addDue(db, ws[0], users[0], s.id, "2026-02-10", {}, "2026-02-20")) as { ok: true; id: string };
      expect(await deleteSchedule(db, ws[0], s.id)).toBe(true);
      expect(await deleteSchedule(db, ws[0], s.id)).toBe(false);
      expect(await getExpense(db, ws[0], r.id)).toMatchObject({ recurringId: null });
    });
    it("keeps workspaces apart and checks the client belongs to the workspace", async () => {
      const s = (await createSchedule(db, ws[0], users[0], tplOf({ amount: "500", gst: "" }), planOf({ startDate: "2026-02-10" }))) as { ok: true; id: string };
      expect(await addDue(db, ws[1], users[1], s.id, "2026-02-10", {}, "2026-02-20")).toMatchObject({ ok: false, reason: "not_found" });
      expect(await skipDue(db, ws[1], users[1], s.id, "2026-02-10", "2026-02-20")).toMatchObject({ ok: false, reason: "not_found" });
      expect(await deleteSchedule(db, ws[1], s.id)).toBe(false);
      expect(await updateSchedule(db, ws[1], s.id, tplOf(), planOf(), true)).toBe("not_found");
      expect(await listSchedules(db, ws[1])).toEqual([]);
      expect(await createSchedule(db, ws[0], users[0], tplOf({ clientId: clientIds[1] }), planOf())).toEqual({ ok: false, reason: "client" });
      expect(await updateSchedule(db, ws[0], s.id, tplOf({ clientId: clientIds[1] }), planOf(), true)).toBe("client");
      await deleteSchedule(db, ws[0], s.id);
    });
    it("is capped at 50 schedules per workspace", async () => {
      const w = ws[1];
      const rows = Array.from({ length: MAX_EXPENSE_SCHEDULES }, () => ({ workspaceId: w, frequency: "monthly" as const, startDate: "2026-01-01", nextDueDate: "2026-01-01", amountMinor: 100n, category: "other" as const, method: "upi" as const }));
      await db.insert(schema.recurringExpenses).values(rows);
      expect(await createSchedule(db, w, users[1], tplOf({ amount: "5", gst: "" }), planOf())).toEqual({ ok: false, reason: "limit" });
      await db.delete(schema.recurringExpenses).where(eq(schema.recurringExpenses.workspaceId, w));
    });
  });

  describe("export and CSV", () => {
    it("lists bills (without their bytes), schedules and the bill's own currency in the account export", async () => {
      const id = await add(0, { originalCurrency: "USD", originalAmount: "24" });
      await saveBill(db, ws[0], users[0], id, { bytes: PNG, mime: "image/png", fileName: "e.png" });
      const s = (await createSchedule(db, ws[0], users[0], tplOf({ amount: "700", gst: "" }), planOf())) as { ok: true; id: string };
      const out = (await exportAccountData(db, ws[0], users[0])) as unknown as { expenses: { id: string; originalMinor: string | null }[]; expenseBills: Record<string, unknown>[]; recurringExpenses: { id: string; amountMinor: string }[] };
      expect(out.expenses.find((e) => e.id === id)?.originalMinor).toBe("2400");
      const bill = out.expenseBills.find((b) => b.expenseId === id)!;
      expect(bill).toMatchObject({ fileName: "e.png", mime: "image/png", sizeBytes: PNG.length });
      expect("data" in bill).toBe(false);
      expect(JSON.stringify(out)).not.toContain(PNG.toString("base64"));
      expect(out.recurringExpenses.find((r) => r.id === s.id)?.amountMinor).toBe("70000");
      expect(() => JSON.stringify(out)).not.toThrow(); // no raw bigint left in the file
      const other = (await exportAccountData(db, ws[1], users[1])) as unknown as { expenseBills: unknown[]; recurringExpenses: unknown[] };
      expect(other.recurringExpenses.find((r) => (r as { id: string }).id === s.id)).toBeUndefined();
      expect(other.expenseBills.find((b) => (b as { expenseId: string }).expenseId === id)).toBeUndefined();
      await deleteSchedule(db, ws[0], s.id);
    });
    it("the CSV has a 'Billed as' column", async () => {
      await add(0, { spentOn: "2026-08-05", originalCurrency: "EUR", originalAmount: "12.34" });
      const csv = expensesCsv(await listExpenses(db, ws[0], { from: "2026-08-01", to: "2026-08-31" }));
      expect(csv).toContain("Billed as");
      expect(csv).toContain("EUR 12.34");
      expect(csv.split("\r\n")[0].split(",")).toHaveLength(11);
    });
  });

  describe("routes", () => {
    const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
    const json = (method: string, payload?: unknown) => new Request("https://app.example.com/api/x", { method, headers: { "content-type": "application/json" }, body: payload === undefined ? undefined : JSON.stringify(payload) });
    const upload = (bytes: Buffer, name = "bill.png", type = "image/png") => {
      const form = new FormData();
      form.append("bill", new File([new Uint8Array(bytes)], name, { type }));
      return new Request("https://app.example.com/api/x", { method: "POST", body: form });
    };
    const as = (w: number, role = "owner") => {
      sessionWorkspace = ws[w];
      sessionUser = users[w];
      sessionRole = role;
    };

    it("every new route needs a session", async () => {
      sessionWorkspace = "";
      const id = crypto.randomUUID();
      expect((await billGet(json("GET"), ctx(id))).status).toBe(401);
      expect((await billPost(upload(PNG), ctx(id))).status).toBe(401);
      expect((await billDelete(json("DELETE"), ctx(id))).status).toBe(401);
      expect((await recurringPost(json("POST", {}))).status).toBe(401);
      expect((await recurringPut(json("PUT", {}), ctx(id))).status).toBe(401);
      expect((await recurringDelete(json("DELETE"), ctx(id))).status).toBe(401);
      expect((await addRoute(json("POST", {}), ctx(id))).status).toBe(401);
      expect((await skipRoute(json("POST", {}), ctx(id))).status).toBe(401);
    });

    it("uploads, serves with safe headers, replaces and removes a bill", async () => {
      as(0);
      const id = await add(0);
      expect((await billGet(json("GET"), ctx(id))).status).toBe(404); // none yet
      const up = await billPost(upload(JPG, "my bill.jpg", "image/jpeg"), ctx(id));
      expect(up.status).toBe(201);
      const got = await billGet(json("GET"), ctx(id));
      expect(got.status).toBe(200);
      expect(got.headers.get("content-type")).toBe("image/jpeg");
      expect(got.headers.get("x-content-type-options")).toBe("nosniff");
      expect(got.headers.get("cache-control")).toBe("private, no-store");
      expect(got.headers.get("content-disposition")).toContain("inline");
      expect(Buffer.compare(Buffer.from(await got.arrayBuffer()), JPG)).toBe(0);
      // A PDF always downloads, never renders inside our pages.
      expect((await billPost(upload(PDF, "b.pdf", "application/pdf"), ctx(id))).status).toBe(201);
      const pdf = await billGet(json("GET"), ctx(id));
      expect(pdf.headers.get("content-type")).toBe("application/pdf");
      expect(pdf.headers.get("content-disposition")).toContain("attachment");
      expect((await billDelete(json("DELETE"), ctx(id))).status).toBe(200);
      expect((await billDelete(json("DELETE"), ctx(id))).status).toBe(404);
    });

    it("refuses a fake picture, an empty file, a too-big file, a missing file and a bad id", async () => {
      as(0);
      const id = await add(0);
      const html = Buffer.from("<html><script>alert(1)</script></html>");
      expect((await billPost(upload(html, "evil.jpg", "image/jpeg"), ctx(id))).status).toBe(422);
      expect((await billPost(upload(Buffer.alloc(0), "e.png"), ctx(id))).status).toBe(422);
      expect((await billPost(upload(Buffer.concat([JPG, Buffer.alloc(MAX_BILL_BYTES)]), "big.jpg", "image/jpeg"), ctx(id))).status).toBe(422);
      expect((await billPost(new Request("https://x", { method: "POST", body: new FormData() }), ctx(id))).status).toBe(400);
      expect((await billPost(new Request("https://x", { method: "POST", body: "nope" }), ctx(id))).status).toBe(400);
      expect((await billPost(upload(PNG), ctx("not-a-uuid"))).status).toBe(404);
      expect(await getBillInfo(db, ws[0], id)).toBeNull();
    });

    it("another workspace's expense is 'not found' for every bill action", async () => {
      as(0);
      const id = await add(0);
      await billPost(upload(PNG), ctx(id));
      as(1);
      expect((await billPost(upload(PNG), ctx(id))).status).toBe(404);
      expect((await billGet(json("GET"), ctx(id))).status).toBe(404);
      expect((await billDelete(json("DELETE"), ctx(id))).status).toBe(404);
    });

    it("roles: an accountant can look but not change; a member can attach but not remove", async () => {
      as(0);
      const id = await add(0);
      await billPost(upload(PNG), ctx(id));
      as(0, "accountant");
      expect((await billGet(json("GET"), ctx(id))).status).toBe(200);
      expect((await billPost(upload(PNG), ctx(id))).status).toBe(403);
      expect((await billDelete(json("DELETE"), ctx(id))).status).toBe(403);
      expect((await recurringPost(json("POST", { ...good, frequency: "monthly", startDate: "2026-06-01" }))).status).toBe(403);
      as(0, "member");
      expect((await billPost(upload(JPG), ctx(id))).status).toBe(201);
      expect((await billDelete(json("DELETE"), ctx(id))).status).toBe(403);
      expect((await recurringPost(json("POST", { ...good, frequency: "monthly", startDate: "2026-06-01" }))).status).toBe(201);
      as(0, "owner");
    });

    it("creates, changes, lists as due, adds, skips and deletes a repeating expense through the API", async () => {
      as(0);
      const res = await recurringPost(json("POST", { ...good, amount: "900", gst: "", frequency: "monthly", startDate: "2026-01-05", workspaceId: ws[1] }));
      expect(res.status).toBe(201);
      const { id } = await res.json();
      expect((await listSchedules(db, ws[0])).some((s) => s.id === id)).toBe(true);
      expect((await listSchedules(db, ws[1])).some((s) => s.id === id)).toBe(false); // a workspace id in the body is ignored
      const bad = await recurringPost(json("POST", { ...good, amount: "abc", frequency: "weekly", startDate: "x" }));
      expect(bad.status).toBe(422);
      expect(Object.keys((await bad.json()).fields).sort()).toEqual(["amount", "frequency", "startDate"]);
      expect((await recurringPut(json("PUT", { ...good, amount: "950", gst: "", frequency: "monthly", startDate: "2026-01-05", active: true }), ctx(id))).status).toBe(200);
      expect((await listSchedules(db, ws[0])).find((s) => s.id === id)?.amountMinor).toBe(95000n);
      expect((await addRoute(json("POST", { dueDate: "not a date" }), ctx(id))).status).toBe(422);
      expect((await addRoute(json("POST", { dueDate: "2026-01-05", amount: "abc" }), ctx(id))).status).toBe(422);
      const added = await addRoute(json("POST", { dueDate: "2026-01-05", amount: "960" }), ctx(id));
      expect(added.status).toBe(200);
      const body = await added.json();
      expect((await getExpense(db, ws[0], body.id))?.amountMinor).toBe(96000n);
      // The same date again: 409, nothing new.
      expect((await addRoute(json("POST", { dueDate: "2026-01-05" }), ctx(id))).status).toBe(409);
      expect((await skipRoute(json("POST", { dueDate: "2026-02-05" }), ctx(id))).status).toBe(200);
      expect((await skipRoute(json("POST", { dueDate: "2026-02-05" }), ctx(id))).status).toBe(409);
      as(1);
      expect((await addRoute(json("POST", { dueDate: "2026-03-05" }), ctx(id))).status).toBe(404);
      expect((await recurringPut(json("PUT", { ...good, frequency: "monthly", startDate: "2026-01-05" }), ctx(id))).status).toBe(404);
      expect((await recurringDelete(json("DELETE"), ctx(id))).status).toBe(404);
      as(0);
      expect((await recurringDelete(json("DELETE"), ctx(id))).status).toBe(200);
      expect((await recurringDelete(json("DELETE"), ctx("nope"))).status).toBe(404);
      expect(await getExpense(db, ws[0], body.id)).not.toBeNull(); // the expense it made stays
    });
  });

  describe("screens (static render)", () => {
    const row = { id: "r1", spentOn: "2026-05-10", amountMinor: 118000n, gstMinor: 18000n, category: "software" as const, vendor: "Acme", vendorGstin: null, billNumber: "B-9", method: "upi" as const, note: "", clientId: null, clientName: null, hasBill: true, recurringId: "s1", originalCurrency: "USD", originalMinor: 1400n };
    const filter = { from: "2026-05-01", to: "2026-05-31", category: null, clientId: null };
    const list = (over: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(ExpenseListView, { rows: [row], totals: { count: 1, amount: 118000n, gst: 18000n }, filter, clients: [], today: "2026-05-15", ...over }));

    it("the list marks a bill, a repeating expense and the bill's own currency, and links to Repeating", () => {
      const html = list();
      expect(html).toContain('aria-label="Has a bill"');
      expect(html).toContain("Repeating");
      expect(html).toContain("Billed as USD 14.00");
      expect(html).toContain('href="/expenses/recurring"');
      expect(list({ rows: [{ ...row, hasBill: false, recurringId: null, originalCurrency: null, originalMinor: null }] })).not.toContain("Has a bill");
    });
    it("the due card says nothing counts until Add, and shows the editable amount, Add and Skip", () => {
      const item = { id: "s1", dueDate: "2026-05-05", moreDue: 2, label: "Landlord", category: "Rent and office", clientName: null, amount: "20000.00", gst: "", amountText: "₹20,000.00" };
      const html = renderToStaticMarkup(createElement(RecurringDueCard, { items: [item], canWrite: true }));
      for (const t of ["1 repeating expense is due", "Nothing is counted", "Landlord", "₹20,000.00", "2 more due after this one", "Add expense", "Skip this date", 'value="20000.00"']) expect(html).toContain(t);
      const view = renderToStaticMarkup(createElement(RecurringDueCard, { items: [item], canWrite: false }));
      expect(view).not.toContain("Add expense");
      expect(renderToStaticMarkup(createElement(RecurringDueCard, { items: [], canWrite: true }))).toBe("");
      expect(renderToStaticMarkup(createElement(RecurringDueCard, { items: [item, { ...item, id: "s2" }], canWrite: true }))).toContain("2 repeating expenses are due");
    });
    it("the manager shows each schedule's state, and the form when adding", () => {
      const s = { id: "s1", active: true, frequency: "monthly", startDate: "2026-01-31", endDate: "", nextDueDate: "2026-06-30", amount: "20000.00", amountText: "₹20,000.00", gst: "", category: "rent_office", vendor: "Landlord", vendorGstin: "", method: "bank_transfer", note: "", clientId: "", clientName: null, ended: false };
      const html = renderToStaticMarkup(createElement(RecurringManager, { schedules: [s, { ...s, id: "s2", active: false }, { ...s, id: "s3", ended: true }], clients: [], today: "2026-06-15", canWrite: true, canDelete: true }));
      for (const t of ["Landlord", "Every month from", "Next due", "Paused", "Finished", "Pause", "Edit", "+ Add a repeating expense"]) expect(html).toContain(t);
      expect(renderToStaticMarkup(createElement(RecurringManager, { schedules: [], clients: [], today: "2026-06-15", canWrite: true, canDelete: true }))).toContain("No repeating expenses yet");
      const ro = renderToStaticMarkup(createElement(RecurringManager, { schedules: [s], clients: [], today: "2026-06-15", canWrite: false, canDelete: false }));
      expect(ro).not.toContain("Edit");
      expect(ro).not.toContain("+ Add a repeating expense");
    });
    it("the expense form has the bill box and the bill's own currency, and the bill box reflects its state", () => {
      const add2 = renderToStaticMarkup(createElement(ExpenseForm, { initial: emptyExpense("2026-05-15"), clients: [], today: "2026-05-15" }));
      for (const t of ["Bill (photo or PDF)", "Attach a bill", "Bill was in another currency?", "Amount on the bill", "USD"]) expect(add2).toContain(t);
      expect(add2).not.toContain('<option value="INR"');
      const withBill = renderToStaticMarkup(createElement(BillBox, { expenseId: "e1", bill: { mime: "image/jpeg", fileName: "a.jpg", sizeBytes: 150 * 1024 } }));
      for (const t of ["Open the bill", "Replace bill", "Remove bill", "150 KB", "/api/expenses/e1/bill"]) expect(withBill).toContain(t);
      const pdf = renderToStaticMarkup(createElement(BillBox, { expenseId: "e1", bill: { mime: "application/pdf", fileName: "a.pdf", sizeBytes: 2048 } }));
      expect(pdf).toContain("Download the bill");
      expect(pdf).not.toContain("<img");
      const view = renderToStaticMarkup(createElement(BillBox, { expenseId: "e1", bill: null, canWrite: false }));
      expect(view).toContain("No bill attached");
      expect(view).not.toContain("Attach a bill");
    });
  });
});
