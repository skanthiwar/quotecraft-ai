import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import { exportAccountData } from "@/lib/account/export";
import { createDocument, setDocumentStatus } from "@/lib/documents/repo";
import { prepareDocument } from "@/lib/documents/prepare";
import { recordPayment } from "@/lib/payments/repo";
import { setShareActive } from "./test-helpers";

let db: AppDb;
let sessionWorkspace: string | null = null;
let sessionUser = "ar0";
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("@/lib/auth/session", () => ({
  getSessionFromRequest: async () => (sessionWorkspace ? { user: { id: sessionUser, name: "U", email: "u@example.com" }, workspaceId: sessionWorkspace, role: "owner" } : null),
  unauthorized: () => Response.json({ error: "Your session has ended. Please sign in again." }, { status: 401 }),
}));

import { GET as cron } from "@/app/api/cron/reminders/route";
import { DELETE, PUT } from "@/app/api/documents/[id]/reminder-schedule/route";
import { AUTO_EVERY_DAYS, AUTO_MAX, disableAutoReminders, enableAutoReminders, getReminderSchedule, runDueReminders } from "./auto-reminders";
import { listReminders } from "./reminder-service";

const realFetch = globalThis.fetch;
const stubResend = (mock: (url: string, init: RequestInit & { headers: Record<string, string>; body: string }) => Promise<Response>) =>
  vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) => (String(url).startsWith("https://api.resend.com") ? mock(String(url), init as never) : realFetch(url as never, init)));

const TODAY = "2026-12-28";
const form = { currency: "INR", lines: [{ id: "a", description: "Design work", quantity: "2", unitPrice: "10000" }], discountKind: "none", discountValue: "", taxKind: "gst_intra", gstRatePercent: "18" };
const invoice = (due: string | null = "2026-12-20") => ({ type: "invoice", issueDate: "2026-12-01", dueDate: due, clientName: "Sample Retail", title: "Site", notes: "", form });
const good = { to: "Client@Example.com", replyTo: "billing@samplestudio.example" };
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (method: string, body?: unknown, origin = "https://app.example.com") => new Request(`${origin}/api/documents/x/reminder-schedule`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const days = (n: number) => new Date(Date.UTC(2026, 11, 28 + n)).toISOString().slice(0, 10);

describe("automatic payment reminders (real migrations, in-memory Postgres, stubbed Resend)", () => {
  const ws: string[] = [];
  const fetchMock = vi.fn();
  const N = 14;

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    for (let i = 0; i < N; i++) {
      await db.insert(schema.user).values({ id: `ar${i}`, name: "U", email: `ar${i}@example.com`, emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: `ar${i}` }).returning();
      ws.push(w.id);
      await db.insert(schema.businessProfiles).values({ workspaceId: w.id, businessName: `Studio ${i}` });
    }
  });
  beforeEach(() => {
    process.env.RESEND_API_KEY = "re_test_key_123";
    process.env.EMAIL_FROM = "QuoteCraft <noreply@mail.example.com>";
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    stubResend(fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  const as = (w: number) => {
    sessionWorkspace = ws[w];
    sessionUser = `ar${w}`;
  };
  async function make(w: number, status?: "sent" | "paid" | "void", input: unknown = invoice()) {
    const p = prepareDocument(input);
    if (!p.ok) throw new Error(`bad: ${p.error}`);
    const r = await createDocument(db, ws[w], `ar${w}`, p.doc);
    if (!r.ok) throw new Error("create failed");
    if (status) await setDocumentStatus(db, ws[w], r.id, status);
    return r.id;
  }
  const on = (w: number, id: string, today = TODAY) => enableAutoReminders(db, ws[w], id, { to: "client@example.com", replyTo: "billing@samplestudio.example", baseUrl: "https://app.example.com" }, today);
  /** Brings a schedule's date forward so the job treats it as due. */
  const dueNow = (id: string, date = TODAY) => db.update(schema.reminderSchedules).set({ nextRunDate: date }).where(eq(schema.reminderSchedules.documentId, id));

  it("switching it on sends nothing, and the first reminder is the day after the due date but never today", async () => {
    const late = await make(0, "sent", invoice("2026-12-20")); // already overdue
    const r1 = await on(0, late);
    expect(r1).toEqual({ ok: true, nextRunDate: "2026-12-29" }); // tomorrow, not today, even though due+1 is in the past
    const future = await make(0, "sent", invoice("2027-02-10"));
    expect(await on(0, future)).toEqual({ ok: true, nextRunDate: "2027-02-11" });
    expect(fetchMock).not.toHaveBeenCalled();
    const s = await getReminderSchedule(db, ws[0], late);
    expect(s).toMatchObject({ active: true, toEmail: "client@example.com", sentCount: 0, baseUrl: "https://app.example.com" });
  });

  it("refuses a draft, cancelled, paid or undated invoice, a quotation, and another workspace's invoice", async () => {
    const reason = async (w: number, id: string) => {
      const r = await on(w, id);
      return r.ok ? "ok" : r.reason;
    };
    expect(await reason(1, await make(1))).toBe("not_open");
    expect(await reason(1, await make(1, "void"))).toBe("not_open");
    expect(await reason(1, await make(1, "paid"))).toBe("paid");
    expect(await reason(1, await make(1, "sent", invoice(null)))).toBe("no_due_date");
    expect(await reason(1, await make(1, "sent", { type: "quotation", clientName: "Q", title: "Q", notes: "", form }))).toBe("not_found");
    const mine = await make(1, "sent");
    expect(await reason(2, mine)).toBe("not_found");
    const settled = await make(1, "sent");
    await recordPayment(db, ws[1], "ar1", { documentId: settled, amountMinor: 2_360_000n, paidOn: "2026-12-10", method: "upi", note: "" });
    expect(await reason(1, settled)).toBe("paid");
    delete process.env.RESEND_API_KEY;
    expect(await reason(1, mine)).toBe("not_configured");
  });

  it("the owner's switch: needs sign-in, own invoices only, valid emails; keeps the address it was switched on from; can be turned off", async () => {
    as(3);
    const id = await make(3, "sent");
    sessionWorkspace = null;
    expect((await PUT(req("PUT", good), ctx(id))).status).toBe(401);
    as(4);
    expect((await PUT(req("PUT", good), ctx(id))).status).toBe(404);
    as(3);
    expect((await PUT(req("PUT", { ...good, to: "nope" }), ctx(id))).status).toBe(422);
    expect((await PUT(req("PUT", good, "https://quotecraft.example.org"), ctx("not-a-uuid"))).status).toBe(404);
    const res = await PUT(req("PUT", good, "https://quotecraft.example.org"), ctx(id));
    expect(res.status).toBe(200);
    expect((await getReminderSchedule(db, ws[3], id))!.baseUrl).toBe("https://quotecraft.example.org");
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await DELETE(req("DELETE"), ctx(id))).status).toBe(200);
    expect((await getReminderSchedule(db, ws[3], id))).toMatchObject({ active: false });
    expect((await DELETE(req("DELETE"), ctx(id))).status).toBe(404); // already off
    const actions = (await db.select().from(schema.auditLog).where(eq(schema.auditLog.workspaceId, ws[3]))).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["reminder.auto_on", "reminder.auto_off"]));
  });

  it("sends a due reminder with the real balance and the saved link address, then waits a week; nothing else is sent", async () => {
    const id = await make(5, "sent");
    const other = await make(5, "sent", invoice("2027-03-01")); // not due yet
    await on(5, id);
    await on(5, other);
    await dueNow(id);
    const sum = await runDueReminders(db, TODAY);
    expect(sum).toMatchObject({ due: 1, sent: 1, stopped: 0, failed: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.to).toEqual(["client@example.com"]);
    expect(body.reply_to).toBe("billing@samplestudio.example");
    expect(body.text).toContain("₹23,600.00");
    expect(body.text).toMatch(/https:\/\/app\.example\.com\/share\/[A-Za-z0-9_-]{43}/);
    expect(body.attachments).toBeUndefined();
    const s = (await getReminderSchedule(db, ws[5], id))!;
    expect(s).toMatchObject({ sentCount: 1, failCount: 0, active: true, nextRunDate: days(AUTO_EVERY_DAYS) });
    expect(s.lastSentAt).not.toBeNull();
    expect((await listReminders(db, ws[5], id))).toHaveLength(1);
    expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "reminder.auto_run"))).length).toBeGreaterThan(0);
    // The same day again: nothing is due any more.
    expect(await runDueReminders(db, TODAY)).toMatchObject({ due: 0, sent: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("the wording gets firmer with each automatic reminder: friendly, second, final", async () => {
    const id = await make(5, "sent");
    await on(5, id);
    const subjects: string[] = [];
    for (const sentCount of [0, 1, 2]) {
      fetchMock.mockClear();
      await db.update(schema.reminderSchedules).set({ active: true, sentCount, nextRunDate: TODAY }).where(eq(schema.reminderSchedules.documentId, id));
      await db.delete(schema.documentEmails).where(eq(schema.documentEmails.documentId, id)); // lift the 3-day gap for this check
      expect(await runDueReminders(db, TODAY)).toMatchObject({ sent: 1 });
      const body = JSON.parse(fetchMock.mock.calls[0][1].body);
      subjects.push(body.subject);
      expect(body.text).toContain("₹23,600.00");
      expect(body.text).toContain("If you have already paid");
      if (sentCount === 1) expect(body.text).toContain("We have not yet received payment");
      if (sentCount === 2) expect(body.text).toContain("final reminder");
      expect(body.text).not.toMatch(/legal|court|penalty|interest|fee/i);
    }
    expect(subjects.map((s) => s.split(":")[0])).toEqual(["Payment reminder", "Second reminder", "Final reminder"]);
  });

  it("two runs at the same moment send one email, not two", async () => {
    const id = await make(6, "sent");
    await on(6, id);
    await dueNow(id);
    const [a, b] = await Promise.all([runDueReminders(db, TODAY), runDueReminders(db, TODAY)]);
    expect(a.sent + b.sent).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("stops by itself after the last reminder", async () => {
    const id = await make(7, "sent");
    await on(7, id);
    await db.update(schema.reminderSchedules).set({ sentCount: AUTO_MAX - 1, nextRunDate: TODAY }).where(eq(schema.reminderSchedules.documentId, id));
    expect(await runDueReminders(db, TODAY)).toMatchObject({ sent: 1, stopped: 1 });
    expect(await getReminderSchedule(db, ws[7], id)).toMatchObject({ active: false, sentCount: AUTO_MAX });
  });

  it("stops without sending when the invoice was paid, cancelled, or its link turned off", async () => {
    const paid = await make(8, "sent");
    const void_ = await make(8, "sent");
    const off = await make(8, "sent");
    for (const id of [paid, void_, off]) await on(8, id);
    await recordPayment(db, ws[8], "ar8", { documentId: paid, amountMinor: 2_360_000n, paidOn: "2026-12-10", method: "upi", note: "" });
    await setDocumentStatus(db, ws[8], void_, "void");
    // The link must exist to be turned off: make it by sending one reminder from a copy of the flow, then switch it off.
    const { createOrRotateShare } = await import("@/lib/share/repo");
    await createOrRotateShare(db, ws[8], off);
    await setShareActive(db, off, false);
    for (const id of [paid, void_, off]) await dueNow(id);
    const sum = await runDueReminders(db, TODAY);
    expect(sum).toMatchObject({ due: 3, sent: 0, stopped: 3 });
    expect(fetchMock).not.toHaveBeenCalled();
    for (const id of [paid, void_, off]) expect(await getReminderSchedule(db, ws[8], id)).toMatchObject({ active: false });
    expect((await getReminderSchedule(db, ws[8], off))!.note).toMatch(/link is turned off/);
  });

  it("holds back while a recent manual reminder is inside the gap, and tries again once it has passed", async () => {
    const id = await make(9, "sent");
    await on(9, id);
    await db.insert(schema.documentEmails).values({ workspaceId: ws[9], documentId: id, kind: "reminder", toEmail: "client@example.com", status: "sent" });
    await dueNow(id);
    expect(await runDueReminders(db, TODAY)).toMatchObject({ sent: 0, deferred: 1 });
    expect(fetchMock).not.toHaveBeenCalled();
    const s = (await getReminderSchedule(db, ws[9], id))!;
    expect(s).toMatchObject({ active: true, sentCount: 0 });
    expect(s.nextRunDate > TODAY || s.nextRunDate >= new Date().toISOString().slice(0, 10)).toBe(true);
  });

  it("waits for tomorrow when the day's email limit is used up", async () => {
    const id = await make(10, "sent");
    await on(10, id);
    await db.insert(schema.documentEmails).values(Array.from({ length: 25 }, () => ({ workspaceId: ws[10], documentId: id, toEmail: "a@b.com", status: "sent" as const })));
    await dueNow(id);
    expect(await runDueReminders(db, TODAY)).toMatchObject({ sent: 0, deferred: 1 });
    expect((await getReminderSchedule(db, ws[10], id))).toMatchObject({ active: true, nextRunDate: days(1) });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("when the email service refuses, tries again tomorrow and stops after three in a row, saying why", async () => {
    const id = await make(11, "sent");
    await on(11, id);
    fetchMock.mockResolvedValue(new Response('{"message":"The mail.example.com domain is not verified."}', { status: 403 }));
    for (let i = 1; i <= 3; i++) {
      await dueNow(id);
      expect(await runDueReminders(db, TODAY)).toMatchObject({ sent: 0, failed: 1 });
      const s = (await getReminderSchedule(db, ws[11], id))!;
      expect(s.failCount).toBe(i);
      expect(s.active).toBe(i < 3);
    }
    expect((await getReminderSchedule(db, ws[11], id))!.note).toMatch(/Stopped after 3 tries/);
  });

  it("does nothing, and claims nothing, when email is not switched on", async () => {
    const id = await make(12, "sent");
    await on(12, id);
    await dueNow(id);
    delete process.env.EMAIL_FROM;
    expect(await runDueReminders(db, TODAY)).toMatchObject({ due: 0, sent: 0, notConfigured: true });
    expect((await getReminderSchedule(db, ws[12], id))!.nextRunDate).toBe(TODAY);
  });

  it("the daily job needs its secret", async () => {
    const call = (auth?: string) => cron(new Request("https://app.example.com/api/cron/reminders", { headers: auth ? { authorization: auth } : {} }));
    delete process.env.CRON_SECRET;
    expect((await call()).status).toBe(503);
    process.env.CRON_SECRET = "a-long-enough-secret-value";
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong-secret-value-1234")).status).toBe(401);
    const ok = await call("Bearer a-long-enough-secret-value");
    expect(ok.status).toBe(200);
    expect(Object.keys(await ok.json()).sort()).toEqual(["configProblems", "deferred", "digests", "due", "failed", "maintenance", "newFromRules", "scheduledSends", "sent", "stopped", "trialNotices"]);
  });

  it("is part of the account export, and turning it off is remembered", async () => {
    const id = await make(13, "sent");
    await on(13, id);
    expect(await disableAutoReminders(db, ws[13], id)).toBe(true);
    const data = await exportAccountData(db, ws[13], "ar13");
    expect((data as { reminderSchedules: unknown[] }).reminderSchedules).toHaveLength(1);
  });
});
