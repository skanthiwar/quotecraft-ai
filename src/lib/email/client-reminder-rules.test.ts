import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import { ClientRemindersForm } from "@/components/clients/client-reminders-form";
import { exportAccountData } from "@/lib/account/export";
import { createDocument, setDocumentStatus } from "@/lib/documents/repo";
import { prepareDocument } from "@/lib/documents/prepare";
import { recordPayment } from "@/lib/payments/repo";

let db: AppDb;
let sessionWorkspace: string | null = null;
let sessionUser = "cr0";
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/lib/auth/session", () => ({
  getSessionFromRequest: async () => (sessionWorkspace ? { user: { id: sessionUser, name: "U", email: "u@example.com" }, workspaceId: sessionWorkspace, role: "owner" } : null),
  unauthorized: () => Response.json({ error: "Your session has ended. Please sign in again." }, { status: 401 }),
}));

import { DELETE as clientDelete, PUT as clientPut } from "@/app/api/clients/[id]/auto-reminders/route";
import { PUT as invoicePut } from "@/app/api/documents/[id]/reminder-schedule/route";
import { disableAutoReminders, enableAutoReminders, getReminderSchedule, runDueReminders } from "./auto-reminders";
import { applyAllClientRules, clientRuleCoverage, disableClientRule, enableClientRule, getClientRule } from "./client-reminder-rules";
import { describePlan, firstRunDate, planSchema, stageFor } from "./reminder-plan";

const realFetch = globalThis.fetch;
const fetchMock = vi.fn();
const TODAY = "2026-12-28";
const days = (n: number) => new Date(Date.UTC(2026, 11, 28 + n)).toISOString().slice(0, 10);
const form = { currency: "INR", lines: [{ id: "a", description: "Design work", quantity: "2", unitPrice: "10000" }], discountKind: "none", discountValue: "", taxKind: "gst_intra", gstRatePercent: "18" };
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (method: string, body?: unknown) => new Request("https://app.example.com/api/clients/x/auto-reminders", { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const base = { baseUrl: "https://app.example.com" };
const addr = { to: "client@example.com", replyTo: "billing@studio.example" };

describe("client-wide and custom automatic reminders (real migrations, in-memory Postgres, stubbed Resend)", () => {
  let wi = 0;
  async function fresh() {
    wi += 1;
    sessionUser = `cr${wi}`;
    await db.insert(schema.user).values({ id: sessionUser, name: "U", email: `${sessionUser}@example.com`, emailVerified: true });
    const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: sessionUser }).returning();
    await db.insert(schema.businessProfiles).values({ workspaceId: w.id, businessName: "Studio Zero" });
    sessionWorkspace = w.id;
    return w.id;
  }
  const client = async (w: string, name = "Sample Retail") => (await db.insert(schema.clients).values({ workspaceId: w, name, email: "client@example.com" }).returning())[0].id;
  async function invoice(w: string, clientId: string | null, due: string | null, status: "draft" | "sent" | "paid" = "sent") {
    const p = prepareDocument({ type: "invoice", issueDate: "2026-12-01", dueDate: due, clientName: "Sample Retail", clientId, title: "Site", notes: "", form } as never);
    if (!p.ok) throw new Error(`bad: ${p.error}`);
    const r = await createDocument(db, w, sessionUser, p.doc);
    if (!r.ok) throw new Error("create failed");
    if (status !== "draft") await setDocumentStatus(db, w, r.id, status);
    return r.id;
  }
  const sched = (id: string) => db.select().from(schema.reminderSchedules).where(eq(schema.reminderSchedules.documentId, id)).then((r) => r[0] ?? null);
  const bodies = () => fetchMock.mock.calls.map((c) => JSON.parse((c[1] as { body: string }).body));

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
  });
  beforeEach(async () => {
    await db.delete(schema.reminderSchedules); // the daily run is global, so start clean
    await db.delete(schema.clientReminderRules);
    process.env.RESEND_API_KEY = "re_test_key_123";
    process.env.EMAIL_FROM = "QuoteCraft <noreply@mail.example.com>";
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) => (String(url).startsWith("https://api.resend.com") ? fetchMock(String(url), init) : realFetch(url as never, init)));
  });
  afterEach(() => vi.unstubAllGlobals());

  describe("the plan", () => {
    it("keeps to sensible limits, picks the wording by position, and says the plan in words", () => {
      const ok = { firstAfterDays: 0, everyDays: 3, max: 6 };
      expect(planSchema.safeParse(ok).success).toBe(true);
      for (const bad of [{ ...ok, everyDays: 2 }, { ...ok, everyDays: 31 }, { ...ok, max: 0 }, { ...ok, max: 7 }, { ...ok, firstAfterDays: -1 }, { ...ok, firstAfterDays: 31 }, { ...ok, max: 2.5 }, { ...ok, max: "3" }]) {
        expect(planSchema.safeParse(bad).success).toBe(false);
      }
      expect([1, 2, 3].map((n) => stageFor(n, 3))).toEqual([1, 2, 3]);
      expect([1, 2].map((n) => stageFor(n, 2))).toEqual([1, 3]);
      expect(stageFor(1, 1)).toBe(1);
      expect([1, 2, 3, 4, 5].map((n) => stageFor(n, 5))).toEqual([1, 2, 2, 2, 3]);
      expect(describePlan({ firstAfterDays: 1, everyDays: 7, max: 3 })).toBe("the first 1 day after the due date, then every 7 days, 3 in all");
      expect(describePlan({ firstAfterDays: 0, everyDays: 5, max: 1 })).toBe("one reminder, on the due date");
      expect(firstRunDate("2026-12-20", 1, TODAY)).toBe(days(1)); // already past: tomorrow, never today
      expect(firstRunDate("2027-01-10", 2, TODAY)).toBe("2027-01-12");
    });
  });

  describe("a rule for the whole client", () => {
    it("covers only this client's Sent, unpaid invoices that have a due date, and sends nothing", async () => {
      const w = await fresh();
      const c = await client(w);
      const other = await client(w, "Other Co");
      const late = await invoice(w, c, "2026-12-10");
      const soon = await invoice(w, c, "2027-01-10");
      const noDue = await invoice(w, c, null);
      const draft = await invoice(w, c, "2026-12-10", "draft");
      const paid = await invoice(w, c, "2026-12-10", "paid");
      const theirs = await invoice(w, other, "2026-12-10");
      const settled = await invoice(w, c, "2026-12-11");
      await recordPayment(db, w, sessionUser, { documentId: settled, amountMinor: 2360000n, paidOn: "2026-12-15", method: "upi", note: "" });

      const before = await clientRuleCoverage(db, w, c, TODAY);
      expect(before.covered.map((x) => x.id).sort()).toEqual([late, soon].sort());
      expect(before.noDueDate).toBe(1);

      const res = await enableClientRule(db, w, c, { ...addr, ...base }, TODAY);
      expect(res).toEqual({ ok: true, created: 2 });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(await sched(late)).toMatchObject({ active: true, fromClientRule: true, toEmail: "client@example.com", everyDays: 7, maxCount: 3, nextRunDate: days(1) }); // overdue: tomorrow, not today
      expect(await sched(soon)).toMatchObject({ nextRunDate: "2027-01-11", sentCount: 0 });
      for (const id of [noDue, draft, paid, theirs, settled]) expect(await sched(id)).toBeNull();
      expect(await getClientRule(db, w, c)).toMatchObject({ active: true, toEmail: "client@example.com" });
    });

    it("follows the chosen plan, is safe to turn on twice, and an invoice the owner turned off stays off", async () => {
      const w = await fresh();
      const c = await client(w);
      const a = await invoice(w, c, "2027-01-10");
      const b = await invoice(w, c, "2027-01-10");
      await enableClientRule(db, w, c, { ...addr, ...base, plan: { firstAfterDays: 3, everyDays: 10, max: 2 } }, TODAY);
      expect(await sched(a)).toMatchObject({ nextRunDate: "2027-01-13", everyDays: 10, maxCount: 2 });
      expect(await enableClientRule(db, w, c, { ...addr, ...base }, TODAY)).toEqual({ ok: true, created: 0 }); // already have schedules
      expect((await db.select().from(schema.reminderSchedules).where(eq(schema.reminderSchedules.workspaceId, w)))).toHaveLength(2);

      expect(await disableAutoReminders(db, w, b)).toBe(true); // owner turns ONE invoice off by hand
      expect(await applyAllClientRules(db, days(1))).toBe(0);
      expect(await sched(b)).toMatchObject({ active: false });
    });

    it("picks up invoices sent later at the next daily run, and gives the client's invoice its own schedule", async () => {
      const w = await fresh();
      const c = await client(w);
      await enableClientRule(db, w, c, { ...addr, ...base }, TODAY);
      const later = await invoice(w, c, "2027-02-01");
      expect(await sched(later)).toBeNull();
      const sum = await runDueReminders(db, TODAY);
      expect(sum).toMatchObject({ newFromRules: 1, due: 0, sent: 0 });
      expect(await sched(later)).toMatchObject({ fromClientRule: true, nextRunDate: "2027-02-02" });
    });

    it("turning it off stops what it started, but not an invoice the owner set up by hand", async () => {
      const w = await fresh();
      const c = await client(w);
      const mine = await invoice(w, c, "2027-01-10");
      const auto = await invoice(w, c, "2027-01-10");
      await enableAutoReminders(db, w, mine, { ...addr, ...base }, TODAY); // by hand first
      await enableClientRule(db, w, c, { ...addr, ...base }, TODAY);
      expect((await sched(mine))!.fromClientRule).toBe(false);
      expect(await disableClientRule(db, w, c)).toBe(true);
      expect(await sched(auto)).toMatchObject({ active: false, note: "You turned off automatic reminders for this client." });
      expect(await sched(mine)).toMatchObject({ active: true });
      expect(await applyAllClientRules(db, TODAY)).toBe(0); // the rule is off, nothing new
      expect(await disableClientRule(db, w, c)).toBe(false); // already off
      // Taking an invoice over by hand after the rule made it
      await enableClientRule(db, w, c, { ...addr, ...base }, TODAY);
      await enableAutoReminders(db, w, auto, { ...addr, ...base }, TODAY);
      expect((await sched(auto))!.fromClientRule).toBe(false);
    });

    it("needs email set up, and never reaches another workspace's client", async () => {
      const w = await fresh();
      const c = await client(w);
      delete process.env.RESEND_API_KEY;
      expect(await enableClientRule(db, w, c, { ...addr, ...base }, TODAY)).toMatchObject({ ok: false, reason: "not_configured" });
      process.env.RESEND_API_KEY = "re_test_key_123";
      const w2 = await fresh();
      expect(await enableClientRule(db, w2, c, { ...addr, ...base }, TODAY)).toMatchObject({ ok: false, reason: "not_found" });
      expect(await getClientRule(db, w2, c)).toBeNull();
      expect(await disableClientRule(db, w2, c)).toBe(false);
    });
  });

  describe("a custom plan, end to end", () => {
    it("every 3 days, 2 in all: friendly first, 'Final reminder' last, then it stops by itself", async () => {
      const w = await fresh();
      const c = await client(w);
      const id = await invoice(w, c, "2026-12-20");
      await enableClientRule(db, w, c, { ...addr, ...base, plan: { firstAfterDays: 1, everyDays: 3, max: 2 } }, TODAY);
      await db.update(schema.reminderSchedules).set({ nextRunDate: TODAY }).where(eq(schema.reminderSchedules.documentId, id));
      expect(await runDueReminders(db, TODAY)).toMatchObject({ sent: 1, stopped: 0 });
      expect(bodies()[0].subject).toMatch(/^Payment reminder:/);
      expect(await sched(id)).toMatchObject({ sentCount: 1, nextRunDate: days(3), active: true }); // the gap is the plan's 3 days
      await db.delete(schema.documentEmails).where(eq(schema.documentEmails.documentId, id)); // lift the 3-day gap for the check
      expect(await runDueReminders(db, days(3))).toMatchObject({ sent: 1, stopped: 1 });
      expect(bodies()[1].subject).toMatch(/^Final reminder:/);
      expect(await sched(id)).toMatchObject({ sentCount: 2, active: false, note: "All 2 automatic reminders have been sent." });
    });

    it("one reminder only: just the friendly one, then done", async () => {
      const w = await fresh();
      const c = await client(w);
      const id = await invoice(w, c, "2026-12-20");
      await enableAutoReminders(db, w, id, { ...addr, ...base, plan: { firstAfterDays: 0, everyDays: 7, max: 1 } }, TODAY);
      await db.update(schema.reminderSchedules).set({ nextRunDate: TODAY }).where(eq(schema.reminderSchedules.documentId, id));
      expect(await runDueReminders(db, TODAY)).toMatchObject({ sent: 1, stopped: 1 });
      expect(bodies()[0].subject).toMatch(/^Payment reminder:/);
    });
  });

  describe("the routes", () => {
    it("the client route needs a session, a valid plan and a client of this workspace, and records the change", async () => {
      sessionWorkspace = null;
      expect((await clientPut(req("PUT", addr), ctx("3f0c2a52-9b1e-4c1e-8f6f-1d2b3c4d5e6f"))).status).toBe(401);
      const w = await fresh();
      const c = await client(w);
      await invoice(w, c, "2027-01-10");
      expect((await clientPut(req("PUT", { ...addr, max: 9 }), ctx(c))).status).toBe(422);
      expect((await clientPut(req("PUT", { ...addr, everyDays: 1 }), ctx(c))).status).toBe(422);
      expect((await clientPut(req("PUT", { ...addr, to: "nope" }), ctx(c))).status).toBe(422);
      expect((await clientPut(req("PUT", addr), ctx("not-an-id"))).status).toBe(404);
      expect((await clientPut(req("PUT", addr), ctx("3f0c2a52-9b1e-4c1e-8f6f-1d2b3c4d5e6f"))).status).toBe(404);
      const ok = await clientPut(req("PUT", { ...addr, firstAfterDays: 2, everyDays: 5, max: 4 }), ctx(c));
      expect(ok.status).toBe(200);
      expect(await ok.json()).toEqual({ ok: true, created: 1 });
      expect(await getClientRule(db, w, c)).toMatchObject({ firstAfterDays: 2, everyDays: 5, maxCount: 4 });
      expect((await clientDelete(req("DELETE"), ctx(c))).status).toBe(200);
      expect((await clientDelete(req("DELETE"), ctx(c))).status).toBe(404);
      const actions = (await db.select().from(schema.auditLog).where(eq(schema.auditLog.workspaceId, w))).map((a) => a.action);
      expect(actions).toEqual(expect.arrayContaining(["reminder.client_on", "reminder.client_off"]));
      delete process.env.EMAIL_FROM;
      expect((await clientPut(req("PUT", addr), ctx(c))).status).toBe(503);
      process.env.EMAIL_FROM = "QuoteCraft <noreply@mail.example.com>";
      // Someone else's client
      const w2 = await fresh();
      expect((await clientPut(req("PUT", addr), ctx(c))).status).toBe(404);
      expect(await getClientRule(db, w2, c)).toBeNull();
    });

    it("the invoice route accepts an optional plan, keeps the default without one, and refuses a bad one", async () => {
      const w = await fresh();
      const a = await invoice(w, null, "2026-12-20");
      const b = await invoice(w, null, "2026-12-20");
      expect((await invoicePut(req("PUT", { ...addr, everyDays: 10, max: 5 }), ctx(a))).status).toBe(200);
      expect(await getReminderSchedule(db, w, a)).toMatchObject({ everyDays: 10, maxCount: 5 });
      expect((await invoicePut(req("PUT", addr), ctx(b))).status).toBe(200);
      expect(await getReminderSchedule(db, w, b)).toMatchObject({ everyDays: 7, maxCount: 3 });
      const bad = await invoicePut(req("PUT", { ...addr, max: 20 }), ctx(b));
      expect(bad.status).toBe(422);
      expect((await bad.json()).error).toMatch(/at most 6/);
    });
  });

  it("the data export includes the client rules", async () => {
    const w = await fresh();
    const c = await client(w);
    await enableClientRule(db, w, c, { ...addr, ...base }, TODAY);
    const out = (await exportAccountData(db, w, sessionUser)) as unknown as { clientReminderRules: { clientId: string; maxCount: number }[] };
    expect(out.clientReminderRules).toEqual([expect.objectContaining({ clientId: c, maxCount: 3 })]);
  });

  it("the client box says what will happen before anything is saved", () => {
    const plan = { firstAfterDays: "1", everyDays: "7", max: "3" };
    const cov = { covered: 3, overdue: 2, already: 0, noDueDate: 1 };
    const off = renderToStaticMarkup(createElement(ClientRemindersForm, { clientId: "c", configured: true, defaultTo: "c@x.co", defaultReplyTo: "me@x.co", plan, coverage: cov, rule: null, preview: true }));
    for (const part of ["Automatic reminders for this client", "Right now this covers 3 unpaid invoices, 2 already overdue (those start tomorrow)", "Nothing is sent when you turn it on", "First reminder, days after the due date", "Turn on for this client", "without you reviewing each one"]) expect(off).toContain(part);
    const on = renderToStaticMarkup(createElement(ClientRemindersForm, { clientId: "c", configured: true, defaultTo: "c@x.co", defaultReplyTo: "me@x.co", plan, coverage: cov, rule: { to: "c@x.co", planLabel: "weekly" } }));
    expect(on).toContain("On.");
    expect(on).toContain("Turn off");
    expect(on).toContain("can be turned off on its own");
    const none = renderToStaticMarkup(createElement(ClientRemindersForm, { clientId: "c", configured: false, defaultTo: "", defaultReplyTo: "", plan, coverage: { covered: 0, overdue: 0, already: 0, noDueDate: 0 }, rule: null }));
    expect(none).toContain("not switched on");
    expect(none).not.toContain("Turn on");
  });
});
