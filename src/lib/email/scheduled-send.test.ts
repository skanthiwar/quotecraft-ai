import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import { addDays, todayIst } from "@/lib/dates";
import { counterYear, MAX_TAX_SERIES } from "@/lib/documents/numbers";
import { createDocument, deleteDocument, setDocumentStatus } from "@/lib/documents/repo";
import { prepareDocument } from "@/lib/documents/prepare";
import { recordPayment } from "@/lib/payments/repo";
import { exportAccountData } from "@/lib/account/export";

let db: AppDb;
let sessionWorkspace: string | null = null;
let sessionUser = "ss0";
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/lib/auth/session", () => ({
  getSessionFromRequest: async () => (sessionWorkspace ? { user: { id: sessionUser, name: "U", email: "u@example.com" }, workspaceId: sessionWorkspace, role: "owner" } : null),
  unauthorized: () => Response.json({ error: "Your session has ended. Please sign in again." }, { status: 401 }),
}));

import { GET as cron } from "@/app/api/cron/reminders/route";
import { DELETE, PUT } from "@/app/api/invoices/[id]/send-schedule/route";
import { SendScheduleForm } from "@/components/share/send-schedule-form";
import { DAILY_EMAIL_CAP } from "./document-mail-service";
import { cancelScheduledSend, getSendSchedule, MAX_SCHEDULE_DAYS, runDueSends, scheduleInvoiceSend } from "./scheduled-send";

const realFetch = globalThis.fetch;
const fetchMock = vi.fn();
const form = { currency: "INR", lines: [{ id: "a", description: "Design work", quantity: "2", unitPrice: "10000" }], discountKind: "none", discountValue: "", taxKind: "gst_intra", gstRatePercent: "18" };
const today = todayIst();
const tomorrow = addDays(today, 1);
const input = (over: Partial<{ sendDate: string }> = {}) => ({ to: "client@example.com", replyTo: "billing@studio.example", message: "Thanks!", sendDate: tomorrow, baseUrl: "https://app.example.com", ...over });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (method: string, body?: unknown) => new Request("https://app.example.com/api/invoices/x/send-schedule", { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });

describe("scheduled invoice sending (real migrations, in-memory Postgres, stubbed Resend)", () => {
  let wi = 0;
  async function fresh() {
    wi += 1;
    sessionUser = `ss${wi}`;
    await db.insert(schema.user).values({ id: sessionUser, name: "U", email: `${sessionUser}@example.com`, emailVerified: true });
    const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: sessionUser }).returning();
    await db.insert(schema.businessProfiles).values({ workspaceId: w.id, businessName: "Studio Zero" });
    sessionWorkspace = w.id;
    return w.id;
  }
  async function invoice(w: string, status: "draft" | "sent" = "draft") {
    const p = prepareDocument({ type: "invoice", issueDate: "2026-01-01", dueDate: "2026-02-01", clientName: "Sample Retail", title: "Site", notes: "", form } as never);
    if (!p.ok) throw new Error("prepare");
    const r = await createDocument(db, w, sessionUser, p.doc);
    if (!r.ok) throw new Error("create");
    if (status !== "draft") await setDocumentStatus(db, w, r.id, status);
    return r.id;
  }
  const statusOf = async (id: string) => (await db.select().from(schema.documents).where(eq(schema.documents.id, id)))[0].status;
  const bodies = () => fetchMock.mock.calls.map((c) => JSON.parse((c[1] as { body: string }).body));

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
  });
  beforeEach(async () => {
    // The daily run is global (it handles every workspace), so each test starts with no schedules left over from another.
    await db.delete(schema.sendSchedules);
    process.env.RESEND_API_KEY = "re_test_key_123";
    process.env.EMAIL_FROM = "QuoteCraft <noreply@mail.example.com>";
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) => (String(url).startsWith("https://api.resend.com") ? fetchMock(String(url), init) : realFetch(url as never, init)));
  });
  afterEach(() => vi.unstubAllGlobals());

  describe("scheduling", () => {
    it("saves a schedule for a draft or a Sent invoice, sends nothing now, and replacing it keeps one row", async () => {
      const w = await fresh();
      const draft = await invoice(w, "draft");
      expect(await scheduleInvoiceSend(db, w, draft, input())).toEqual({ ok: true, sendDate: tomorrow });
      const sent = await invoice(w, "sent");
      expect((await scheduleInvoiceSend(db, w, sent, input())).ok).toBe(true);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(await statusOf(draft)).toBe("draft"); // scheduling does not change the invoice
      const later = addDays(today, 5);
      await scheduleInvoiceSend(db, w, draft, input({ sendDate: later }));
      const rows = await db.select().from(schema.sendSchedules).where(eq(schema.sendSchedules.documentId, draft));
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ sendDate: later, status: "scheduled", toEmail: "client@example.com", baseUrl: "https://app.example.com" });
    });

    it("only allows tomorrow up to 90 days ahead, and real dates", async () => {
      const w = await fresh();
      const id = await invoice(w);
      for (const bad of [today, addDays(today, -3), addDays(today, MAX_SCHEDULE_DAYS + 1), "2026-13-45", "tomorrow", ""]) {
        expect(await scheduleInvoiceSend(db, w, id, input({ sendDate: bad }))).toMatchObject({ ok: false, reason: "bad_date" });
      }
      expect((await scheduleInvoiceSend(db, w, id, input({ sendDate: addDays(today, MAX_SCHEDULE_DAYS) }))).ok).toBe(true);
      expect(await getSendSchedule(db, w, id)).toMatchObject({ sendDate: addDays(today, MAX_SCHEDULE_DAYS) });
    });

    it("refuses paid, cancelled and other people's invoices, quotations, and when email is not set up", async () => {
      const w = await fresh();
      const paid = await invoice(w, "sent");
      await recordPayment(db, w, sessionUser, { documentId: paid, amountMinor: 2360000n, paidOn: today, method: "upi", note: "" });
      expect(await scheduleInvoiceSend(db, w, paid, input())).toMatchObject({ ok: false, reason: "not_open" });
      const voided = await invoice(w, "sent");
      await setDocumentStatus(db, w, voided, "void");
      expect(await scheduleInvoiceSend(db, w, voided, input())).toMatchObject({ ok: false, reason: "not_open" });
      const q = prepareDocument({ type: "quotation", issueDate: "2026-01-01", clientName: "N", title: "T", notes: "", form } as never);
      if (!q.ok) throw new Error("prepare");
      const qr = await createDocument(db, w, sessionUser, q.doc);
      if (!qr.ok) throw new Error("create");
      expect(await scheduleInvoiceSend(db, w, qr.id, input())).toMatchObject({ ok: false, reason: "not_found" });
      const w2 = await fresh();
      expect(await scheduleInvoiceSend(db, w2, paid, input())).toMatchObject({ ok: false, reason: "not_found" });
      const mine = await invoice(w2);
      delete process.env.RESEND_API_KEY;
      expect(await scheduleInvoiceSend(db, w2, mine, input())).toMatchObject({ ok: false, reason: "not_configured" });
    });

    it("can be cancelled while waiting, once, and not after it was sent", async () => {
      const w = await fresh();
      const id = await invoice(w);
      expect(await cancelScheduledSend(db, w, id)).toBe(false);
      await scheduleInvoiceSend(db, w, id, input());
      expect(await cancelScheduledSend(db, w, id)).toBe(true);
      expect(await getSendSchedule(db, w, id)).toMatchObject({ status: "cancelled" });
      expect(await cancelScheduledSend(db, w, id)).toBe(false);
      const out = await runDueSends(db, tomorrow);
      expect(out.due).toBe(0); // only this test's (cancelled) schedule exists
      expect(fetchMock).not.toHaveBeenCalled();
      await scheduleInvoiceSend(db, w, id, input()); // schedule again after cancelling
      await runDueSends(db, tomorrow);
      expect(await cancelScheduledSend(db, w, id)).toBe(false); // already sent
    });
  });

  describe("the daily run", () => {
    it("emails the invoice on its date with the PDF attached, marks a draft Sent, and logs it", async () => {
      const w = await fresh();
      const id = await invoice(w, "draft");
      await scheduleInvoiceSend(db, w, id, input());
      expect((await runDueSends(db, today)).due).toBe(0); // not due yet: nothing happens
      expect(fetchMock).not.toHaveBeenCalled();
      expect(await statusOf(id)).toBe("draft");

      const out = await runDueSends(db, tomorrow);
      expect(out).toMatchObject({ due: 1, sent: 1, failed: 0, cancelled: 0 });
      expect(await statusOf(id)).toBe("sent");
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const sent = bodies()[0];
      expect(sent.to).toEqual(["client@example.com"]);
      expect(sent.text).toContain("₹23,600.00");
      expect(sent.text).toContain("Thanks!");
      expect(sent.text).toContain("https://app.example.com/share/");
      expect(Buffer.from(sent.attachments[0].content, "base64").subarray(0, 5).toString()).toBe("%PDF-");
      const row = await getSendSchedule(db, w, id);
      expect(row).toMatchObject({ status: "sent", note: null });
      expect(row?.sentAt).toBeInstanceOf(Date);
      const mails = await db.select().from(schema.documentEmails).where(eq(schema.documentEmails.documentId, id));
      expect(mails).toMatchObject([{ kind: "document", status: "sent", toEmail: "client@example.com" }]);
      const audit = await db.select().from(schema.auditLog).where(eq(schema.auditLog.targetId, id));
      expect(audit.map((a) => a.action)).toContain("invoice.send_run");
    });

    it("gives a draft its invoice number when it is sent, and keeps that number when a failed send puts it back to draft", async () => {
      const w = await fresh();
      const id = await invoice(w, "draft");
      const numberOf = async () => (await db.select().from(schema.documents).where(eq(schema.documents.id, id)))[0].number;
      expect(await numberOf()).toBeNull(); // saving a draft numbers nothing
      await scheduleInvoiceSend(db, w, id, input());
      fetchMock.mockResolvedValue(new Response("{}", { status: 500 }));
      await runDueSends(db, tomorrow);
      expect(await statusOf(id)).toBe("draft");
      const kept = await numberOf();
      expect(kept).toMatch(/^INV-\d{4}-0001$/); // given for the send, and not taken back
      expect(await setDocumentStatus(db, w, id, "sent")).toBe(true); // issuing it again by hand reuses the same number
      expect(await numberOf()).toBe(kept);
      const [c] = await db.select().from(schema.documentCounters).where(eq(schema.documentCounters.workspaceId, w));
      expect(c.last).toBe(1);
    });

    it("a send that cannot be numbered (financial-year series full) is not emailed, and the invoice stays a draft", async () => {
      const w = await fresh();
      await db.update(schema.workspaces).set({ numberStyle: "financial" }).where(eq(schema.workspaces.id, w));
      await db.insert(schema.documentCounters).values({ workspaceId: w, type: "invoice", year: counterYear("financial", today), last: MAX_TAX_SERIES });
      const id = await invoice(w, "draft");
      await scheduleInvoiceSend(db, w, id, input());
      const out = await runDueSends(db, tomorrow);
      expect(out).toMatchObject({ sent: 0, failed: 1 });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(await statusOf(id)).toBe("draft");
      expect((await getSendSchedule(db, w, id))?.note).toMatch(/numbers have run out.*Nothing was sent/);
    });

    it("a Sent invoice stays Sent, and running again (or two runs at once) never emails it twice", async () => {
      const w = await fresh();
      const id = await invoice(w, "sent");
      await scheduleInvoiceSend(db, w, id, input());
      const [a, b] = await Promise.all([runDueSends(db, tomorrow), runDueSends(db, tomorrow)]);
      expect(a.sent + b.sent).toBe(1);
      await runDueSends(db, addDays(tomorrow, 1));
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(await statusOf(id)).toBe("sent");
    });

    it("catches up when a day was missed", async () => {
      const w = await fresh();
      const id = await invoice(w);
      await scheduleInvoiceSend(db, w, id, input());
      expect((await runDueSends(db, addDays(tomorrow, 3))).sent).toBe(1);
    });

    it("cancels by itself, without emailing, when the invoice was paid, cancelled, deleted, or already emailed", async () => {
      const w = await fresh();
      const paid = await invoice(w, "sent");
      const voided = await invoice(w, "sent");
      const gone = await invoice(w, "draft");
      const emailed = await invoice(w, "sent");
      for (const id of [paid, voided, gone, emailed]) await scheduleInvoiceSend(db, w, id, input());
      await recordPayment(db, w, sessionUser, { documentId: paid, amountMinor: 2360000n, paidOn: today, method: "upi", note: "" });
      await setDocumentStatus(db, w, voided, "void");
      await deleteDocument(db, w, gone); // the schedule row goes with it
      await db.insert(schema.documentEmails).values({ workspaceId: w, documentId: emailed, kind: "document", toEmail: "client@example.com", status: "sent" });
      const out = await runDueSends(db, tomorrow);
      expect(out.sent).toBe(0);
      expect(out.cancelled).toBe(3);
      expect(fetchMock).not.toHaveBeenCalled();
      expect((await getSendSchedule(db, w, paid))?.note).toContain("already paid");
      expect((await getSendSchedule(db, w, voided))?.note).toContain("cancelled");
      expect((await getSendSchedule(db, w, emailed))?.note).toContain("already emailed");
      expect(await getSendSchedule(db, w, gone)).toBeNull();
    });

    it("a failed send leaves a draft as a draft, says so in plain words, and does not retry", async () => {
      const w = await fresh();
      const id = await invoice(w, "draft");
      await scheduleInvoiceSend(db, w, id, input());
      fetchMock.mockResolvedValue(new Response('{"message":"secret provider detail"}', { status: 500 }));
      const out = await runDueSends(db, tomorrow);
      expect(out).toMatchObject({ sent: 0, failed: 1 });
      expect(await statusOf(id)).toBe("draft");
      const row = await getSendSchedule(db, w, id);
      expect(row?.status).toBe("failed");
      expect(row?.note).toContain("Nothing was sent");
      expect(row?.note).not.toContain("secret provider detail");
      fetchMock.mockClear();
      await runDueSends(db, addDays(tomorrow, 1));
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("at the daily limit it waits a day (and a draft stays a draft), then sends", async () => {
      const w = await fresh();
      const id = await invoice(w, "draft");
      await scheduleInvoiceSend(db, w, id, input());
      const filler = await invoice(w, "sent");
      await db.insert(schema.documentEmails).values(Array.from({ length: DAILY_EMAIL_CAP }, () => ({ workspaceId: w, documentId: filler, toEmail: "x@example.com", status: "sent" as const })));
      const out = await runDueSends(db, tomorrow);
      expect(out).toMatchObject({ sent: 0, deferred: 1 });
      expect(await statusOf(id)).toBe("draft");
      expect(await getSendSchedule(db, w, id)).toMatchObject({ status: "scheduled", sendDate: addDays(tomorrow, 1) });
      expect(fetchMock).not.toHaveBeenCalled();
      await db.delete(schema.documentEmails).where(eq(schema.documentEmails.documentId, filler));
      expect((await runDueSends(db, addDays(tomorrow, 1))).sent).toBe(1);
    });

    it("does nothing when email is not set up", async () => {
      const w = await fresh();
      const id = await invoice(w);
      await scheduleInvoiceSend(db, w, id, input());
      delete process.env.RESEND_API_KEY;
      expect(await runDueSends(db, tomorrow)).toMatchObject({ notConfigured: true, sent: 0 });
      expect(await getSendSchedule(db, w, id)).toMatchObject({ status: "scheduled" });
    });
  });

  describe("the routes and the daily job", () => {
    it("PUT and DELETE need a session, only touch your own invoices, validate, and audit", async () => {
      const w = await fresh();
      const id = await invoice(w);
      sessionWorkspace = null;
      expect((await PUT(req("PUT", { sendDate: tomorrow, to: "a@b.co", replyTo: "c@d.co" }), ctx(id))).status).toBe(401);
      expect((await DELETE(req("DELETE"), ctx(id))).status).toBe(401);
      const w2 = await fresh();
      expect((await PUT(req("PUT", { sendDate: tomorrow, to: "a@b.co", replyTo: "c@d.co" }), ctx(id))).status).toBe(404);
      expect((await PUT(req("PUT", { sendDate: tomorrow, to: "a@b.co", replyTo: "c@d.co" }), ctx("nope"))).status).toBe(404);
      expect(w2).not.toBe(w);
      sessionWorkspace = w;
      for (const [body, text] of [[{ sendDate: "x", to: "a@b.co", replyTo: "c@d.co" }, "date"], [{ sendDate: tomorrow, to: "nope", replyTo: "c@d.co" }, "client"], [{ sendDate: tomorrow, to: "a@b.co", replyTo: "nope" }, "replies"], [{ sendDate: tomorrow, to: "a@b.co", replyTo: "c@d.co", message: "x".repeat(601) }, "too long"]] as const) {
        const res = await PUT(req("PUT", body), ctx(id));
        expect(res.status).toBe(422);
        expect((await res.json()).error).toContain(text);
      }
      expect((await PUT(req("PUT", { sendDate: today, to: "a@b.co", replyTo: "c@d.co" }), ctx(id))).status).toBe(422);
      const ok = await PUT(req("PUT", { sendDate: tomorrow, to: "A@B.co", replyTo: "c@d.co", message: "hi" }), ctx(id));
      expect(ok.status).toBe(200);
      expect((await getSendSchedule(db, w, id))?.toEmail).toBe("a@b.co");
      expect((await DELETE(req("DELETE"), ctx(id))).status).toBe(200);
      expect((await DELETE(req("DELETE"), ctx(id))).status).toBe(404);
      const audit = await db.select().from(schema.auditLog).where(eq(schema.auditLog.targetId, id));
      expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(["invoice.send_scheduled", "invoice.send_cancelled"]));
      delete process.env.RESEND_API_KEY;
      expect((await PUT(req("PUT", { sendDate: tomorrow, to: "a@b.co", replyTo: "c@d.co" }), ctx(id))).status).toBe(503);
    });

    it("the daily job runs the scheduled sends too, reports the counts, and refuses without the secret", async () => {
      process.env.CRON_SECRET = "a-long-secret-value-123";
      const w = await fresh();
      const id = await invoice(w);
      await scheduleInvoiceSend(db, w, id, input());
      await db.update(schema.sendSchedules).set({ sendDate: today }).where(eq(schema.sendSchedules.documentId, id)); // due today
      expect((await cron(new Request("https://app.example.com/api/cron/reminders"))).status).toBe(401);
      expect(fetchMock).not.toHaveBeenCalled();
      const res = await cron(new Request("https://app.example.com/api/cron/reminders", { headers: { authorization: "Bearer a-long-secret-value-123" } }));
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.scheduledSends).toMatchObject({ sent: 1 });
      expect(body).toHaveProperty("due");
      expect(JSON.stringify(body)).not.toContain("client@example.com");
    });

    it("is included in the account export", async () => {
      const w = await fresh();
      const id = await invoice(w);
      await scheduleInvoiceSend(db, w, id, input());
      const data = await exportAccountData(db, w, sessionUser);
      expect((data as { sendSchedules: unknown[] }).sendSchedules).toHaveLength(1);
    });
  });

  it("the screen states what will happen, and offers nothing when email is off", () => {
    const base = { documentId: "i", isDraft: true, sandbox: true, defaultTo: "c@x.co", defaultReplyTo: "me@x.co", minDate: tomorrow, maxDate: addDays(today, 90) };
    const open = renderToStaticMarkup(createElement(SendScheduleForm, { ...base, configured: true, schedule: null, preview: true }));
    for (const part of ["Schedule sending", "Send on", "about 9 am India time", "mark the invoice Sent", "You can cancel until then", "test address"]) expect(open).toContain(part);
    const waiting = renderToStaticMarkup(createElement(SendScheduleForm, { ...base, configured: true, schedule: { status: "scheduled", sendDate: tomorrow, sendLabel: "29 Dec 2026", to: "c@x.co", note: null, message: "" } }));
    expect(waiting).toContain("Cancel scheduled send");
    expect(waiting).toContain("29 Dec 2026");
    const failed = renderToStaticMarkup(createElement(SendScheduleForm, { ...base, configured: true, schedule: { status: "failed", sendDate: tomorrow, sendLabel: "29 Dec 2026", to: "c@x.co", note: "Nothing was sent.", message: "" } }));
    expect(failed).toContain("Not sent.");
    expect(failed).toContain("Schedule again");
    const off = renderToStaticMarkup(createElement(SendScheduleForm, { ...base, configured: false, schedule: null }));
    expect(off).toContain("not switched on");
    expect(off).not.toContain("Schedule a send");
  });
});
