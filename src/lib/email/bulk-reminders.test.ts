import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import { createDocument, setDocumentStatus } from "@/lib/documents/repo";
import { prepareDocument } from "@/lib/documents/prepare";
import { recordPayment } from "@/lib/payments/repo";
import { consume } from "@/lib/rate-limit";
import { setShareActive } from "./test-helpers";

let db: AppDb;
let sessionWorkspace: string | null = null;
let sessionUser = "bk0";
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/lib/auth/session", () => ({
  getSessionFromRequest: async () => (sessionWorkspace ? { user: { id: sessionUser, name: "U", email: "u@example.com" }, workspaceId: sessionWorkspace, role: "owner" } : null),
  unauthorized: () => Response.json({ error: "Your session has ended. Please sign in again." }, { status: 401 }),
}));

import { POST } from "@/app/api/reports/overdue/remind/route";
import { BulkReminderForm } from "@/components/reports/bulk-reminder-form";
import { DAILY_EMAIL_CAP } from "./document-mail-service";
import { BULK_MAX, bulkCandidates, sendBulkReminders } from "./bulk-reminders";
import { listReminders } from "./reminder-service";

const realFetch = globalThis.fetch;
const fetchMock = vi.fn();
const form = { currency: "INR", lines: [{ id: "a", description: "Design work", quantity: "2", unitPrice: "10000" }], discountKind: "none", discountValue: "", taxKind: "gst_intra", gstRatePercent: "18" };
const post = (body: unknown) => new Request("https://app.example.com/api/reports/overdue/remind", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const input = { replyTo: "billing@samplestudio.example", baseUrl: "https://app.example.com" };

describe("reminders for several unpaid invoices at once (real migrations, in-memory Postgres, stubbed Resend)", () => {
  const ws: string[] = [];
  let n = 0;
  let wi = 0;

  /** A fresh workspace/user per test, so the hourly and daily limits never leak between tests. */
  async function fresh() {
    wi += 1;
    sessionUser = `bk${wi}`;
    await db.insert(schema.user).values({ id: sessionUser, name: "U", email: `${sessionUser}@example.com`, emailVerified: true });
    const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: sessionUser }).returning();
    await db.insert(schema.businessProfiles).values({ workspaceId: w.id, businessName: "Studio Zero" });
    ws.push(w.id);
    sessionWorkspace = w.id;
    return w.id;
  }
  /** A Sent invoice (23,600 owed) for a saved client with this email (null = client without email, "none" = no client). */
  async function invoice(w: string, email: string | null | "none") {
    n += 1;
    let clientId: string | undefined;
    if (email !== "none") {
      const [c] = await db.insert(schema.clients).values({ workspaceId: w, name: `Client ${n}`, email }).returning();
      clientId = c.id;
    }
    const p = prepareDocument({ type: "invoice", issueDate: "2020-01-01", dueDate: "2020-01-15", clientId, clientName: `Client ${n}`, title: "Site", notes: "", form } as never);
    if (!p.ok) throw new Error("prepare");
    const r = await createDocument(db, w, sessionUser, p.doc);
    if (!r.ok) throw new Error("create");
    await setDocumentStatus(db, w, r.id, "sent");
    return r.id;
  }
  const sentBodies = () => fetchMock.mock.calls.map((c) => JSON.parse((c[1] as { body: string }).body));

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
  });
  beforeEach(() => {
    process.env.RESEND_API_KEY = "re_test_key_123";
    process.env.EMAIL_FROM = "QuoteCraft <noreply@mail.example.com>";
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) => (String(url).startsWith("https://api.resend.com") ? fetchMock(String(url), init) : realFetch(url as never, init)));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("candidates: saved client email, and why one cannot be reminded now", async () => {
    const w = await fresh();
    const ok = await invoice(w, "a@client.example");
    const noEmail = await invoice(w, null);
    const noClient = await invoice(w, "none");
    const off = await invoice(w, "b@client.example");
    const recent = await invoice(w, "c@client.example");
    await sendBulkReminders(db, w, sessionUser, [off], input); // makes its link
    await setShareActive(db, off, false);
    await sendBulkReminders(db, w, sessionUser, [recent], input);
    const c = await bulkCandidates(db, w, [ok, noEmail, noClient, off, recent, "00000000-0000-4000-8000-000000000000"]);
    expect(c.get(ok)).toMatchObject({ email: "a@client.example", blocked: null });
    expect(c.get(noEmail)).toMatchObject({ email: null, blocked: "no_email" });
    expect(c.get(noClient)).toMatchObject({ email: null, blocked: "no_email" });
    expect(c.get(off)?.blocked).toBe("link_off");
    expect(c.get(recent)?.blocked).toBe("recent_reminder");
    expect(c.has("00000000-0000-4000-8000-000000000000")).toBe(false);
    // another workspace sees none of these
    const w2 = await fresh();
    expect((await bulkCandidates(db, w2, [ok])).size).toBe(0);
  });

  it("sends one reminder per invoice, each to that client's own saved email, and logs each", async () => {
    const w = await fresh();
    const ids = [await invoice(w, "one@client.example"), await invoice(w, "two@client.example"), await invoice(w, "three@client.example")];
    const res = await sendBulkReminders(db, w, sessionUser, ids, input);
    expect(res.sent).toBe(3);
    expect(res.stoppedBecause).toBeNull();
    expect(res.outcomes.map((o) => o.status)).toEqual(["sent", "sent", "sent"]);
    expect(sentBodies().map((b) => b.to[0])).toEqual(["one@client.example", "two@client.example", "three@client.example"]);
    for (const b of sentBodies()) {
      expect(b.subject).toMatch(/reminder/i);
      expect(b.text).toContain("₹23,600.00");
    }
    for (const id of ids) expect((await listReminders(db, w, id))[0].status).toBe("sent");
  });

  it("skips what cannot be reminded without sending anything for it, and ignores repeated ids", async () => {
    const w = await fresh();
    const good = await invoice(w, "ok@client.example");
    const noEmail = await invoice(w, null);
    const paid = await invoice(w, "paid@client.example");
    await recordPayment(db, w, sessionUser, { documentId: paid, amountMinor: 2360000n, paidOn: "2026-12-28", method: "upi", note: "" });
    const res = await sendBulkReminders(db, w, sessionUser, [good, good, noEmail, paid], input);
    expect(res.outcomes).toHaveLength(3); // the repeat is dropped
    expect(res.outcomes.find((o) => o.invoiceId === noEmail)).toMatchObject({ status: "skipped" });
    expect(res.outcomes.find((o) => o.invoiceId === paid)).toMatchObject({ status: "skipped" });
    expect(res.sent).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // sending the same one again at once is refused by the per-invoice cooldown
    fetchMock.mockClear();
    const again = await sendBulkReminders(db, w, sessionUser, [good], input);
    expect(again.outcomes[0]).toMatchObject({ status: "skipped" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a batch holds at most BULK_MAX invoices", async () => {
    const w = await fresh();
    const ids: string[] = [];
    for (let i = 0; i < BULK_MAX + 3; i++) ids.push(await invoice(w, `m${i}@client.example`));
    const res = await sendBulkReminders(db, w, sessionUser, ids, input);
    expect(res.outcomes).toHaveLength(BULK_MAX);
    expect(fetchMock).toHaveBeenCalledTimes(BULK_MAX);
  });

  it("stops (does not skip ahead) when the daily cap is reached, and says so", async () => {
    const w = await fresh();
    const ids = [await invoice(w, "a@client.example"), await invoice(w, "b@client.example"), await invoice(w, "c@client.example")];
    await db.insert(schema.documentEmails).values(Array.from({ length: DAILY_EMAIL_CAP - 1 }, () => ({ workspaceId: w, documentId: ids[0], toEmail: "x@example.com", status: "sent" as const })));
    const res = await sendBulkReminders(db, w, sessionUser, ids, input);
    expect(res.sent).toBe(1);
    expect(res.outcomes.map((o) => o.status)).toEqual(["sent", "not_attempted", "not_attempted"]);
    expect(res.stoppedBecause).toContain("limit");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("stops when the hourly email limit is reached", async () => {
    const w = await fresh();
    const ids = [await invoice(w, "a@client.example"), await invoice(w, "b@client.example")];
    for (let i = 0; i < 10; i++) await consume(db, `email:${sessionUser}`, { limit: 10, windowSec: 3600 });
    const res = await sendBulkReminders(db, w, sessionUser, ids, input);
    expect(res.sent).toBe(0);
    expect(res.outcomes.every((o) => o.status === "not_attempted")).toBe(true);
    expect(res.stoppedBecause).toContain("last hour");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("one refused send is reported as failed and the rest still go; a sender-setup problem stops the batch", async () => {
    const w = await fresh();
    const ids = [await invoice(w, "a@client.example"), await invoice(w, "b@client.example")];
    fetchMock.mockResolvedValueOnce(new Response('{"message":"secret provider detail"}', { status: 500 })).mockResolvedValue(new Response("{}", { status: 200 }));
    const res = await sendBulkReminders(db, w, sessionUser, ids, input);
    expect(res.outcomes.map((o) => o.status)).toEqual(["failed", "sent"]);
    expect(JSON.stringify(res)).not.toContain("secret provider detail");
    const failedRows = await db.select().from(schema.documentEmails).where(and(eq(schema.documentEmails.documentId, ids[0]), eq(schema.documentEmails.status, "failed")));
    expect(failedRows).toHaveLength(1);

    const w2 = await fresh();
    const more = [await invoice(w2, "a@client.example"), await invoice(w2, "b@client.example")];
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response('{"message":"The domain is not verified"}', { status: 403 }));
    const res2 = await sendBulkReminders(db, w2, sessionUser, more, input);
    expect(res2.outcomes[0].status).toBe("failed");
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(2);
  });

  describe("the route", () => {
    it("needs a session, an invoice list of 1 to 10, a reply address and the confirm flag; and email must be configured", async () => {
      const w = await fresh();
      const id = await invoice(w, "a@client.example");
      sessionWorkspace = null;
      expect((await POST(post({ invoiceIds: [id], replyTo: "b@x.com", confirm: true }))).status).toBe(401);
      sessionWorkspace = w;
      for (const [body, text] of [
        [{ invoiceIds: [], replyTo: "b@x.com", confirm: true }, "at least one"],
        [{ invoiceIds: Array.from({ length: 11 }, () => "00000000-0000-4000-8000-000000000000"), replyTo: "b@x.com", confirm: true }, "10"],
        [{ invoiceIds: ["nope"], replyTo: "b@x.com", confirm: true }, ""],
        [{ invoiceIds: [id], replyTo: "nope", confirm: true }, "replies"],
        [{ invoiceIds: [id], replyTo: "b@x.com" }, "confirm"],
        [{ invoiceIds: [id], replyTo: "b@x.com", confirm: false }, "confirm"],
      ] as const) {
        const res = await POST(post(body));
        expect(res.status).toBe(422);
        expect((await res.json()).error.toLowerCase()).toContain(text);
      }
      expect(fetchMock).not.toHaveBeenCalled();
      delete process.env.RESEND_API_KEY;
      expect((await POST(post({ invoiceIds: [id], replyTo: "b@x.com", confirm: true }))).status).toBe(503);
    });

    it("sends to saved addresses only (a typed address is ignored), refuses other workspaces' invoices, and audits", async () => {
      const w = await fresh();
      const mine = await invoice(w, "saved@client.example");
      const w2 = await fresh();
      const theirs = await invoice(w2, "theirs@client.example");
      sessionWorkspace = w;
      sessionUser = (await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, w)))[0].ownerUserId;
      const res = await POST(post({ invoiceIds: [mine, theirs], replyTo: "Me@Studio.example", confirm: true, to: "attacker@evil.example" }));
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.sent).toBe(1);
      expect(body.outcomes.find((o: { invoiceId: string }) => o.invoiceId === theirs)).toMatchObject({ status: "skipped" });
      expect(sentBodies().map((b) => b.to[0])).toEqual(["saved@client.example"]);
      expect(JSON.stringify(sentBodies())).not.toContain("attacker@evil.example");
      expect(JSON.stringify(sentBodies())).not.toContain("theirs@client.example");
      const audit = await db.select().from(schema.auditLog).where(eq(schema.auditLog.workspaceId, w));
      expect(audit.map((a) => a.action)).toContain("email.reminder");
      expect(await listReminders(db, w2, theirs)).toEqual([]);
    });
  });

  it("the screen lists who would be emailed, explains each blocked one, and has no editable address", () => {
    const items = [
      { id: "1", number: "INV-1", clientName: "Laksh", email: "laksh@client.example", clientId: "c1", currency: "INR", blocked: null, balance: "₹62,100.00", overdue: true, daysOverdue: 12 },
      { id: "2", number: "INV-2", clientName: "Bakery", email: null, clientId: null, currency: "INR", blocked: "no_email" as const, balance: "₹1.00", overdue: false, daysOverdue: 0 },
      { id: "3", number: "INV-3", clientName: "Abc", email: "abc@client.example", clientId: "c3", currency: "INR", blocked: "recent_reminder" as const, balance: "₹2.00", overdue: true, daysOverdue: 3 },
    ];
    const html = renderToStaticMarkup(createElement(BulkReminderForm, { items, configured: true, sandbox: true, defaultReplyTo: "me@studio.example", left: 24, max: 10 }));
    expect(html).toContain("Remind several clients at once");
    expect(html).toContain("Choose invoices");
    expect(html).toContain("test address"); // sandbox warning
    const off = renderToStaticMarkup(createElement(BulkReminderForm, { items, configured: false, sandbox: false, defaultReplyTo: "", left: 24, max: 10 }));
    expect(off).toContain("not switched on");
    expect(off).not.toContain("Choose invoices");
  });
});
