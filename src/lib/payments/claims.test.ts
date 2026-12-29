import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import { PaidNotice } from "@/components/share/paid-notice";
import { PaymentClaimsForm } from "@/components/invoices/payment-claims-form";
import { PublicDocumentView } from "@/components/share/public-document-view";
import { exportAccountData } from "@/lib/account/export";
import { addDays, todayIst } from "@/lib/dates";
import { createDocument, setDocumentStatus } from "@/lib/documents/repo";
import { prepareDocument } from "@/lib/documents/prepare";
import { sendInvoiceReminder } from "@/lib/email/reminder-service";
import { enableAutoReminders, getReminderSchedule, runDueReminders } from "@/lib/email/auto-reminders";
import { sendBulkReminders } from "@/lib/email/bulk-reminders";
import { sendCombinedReminder } from "@/lib/email/combined-reminder";
import { paidNoticeEmailMessage } from "@/lib/email/paid-notice-email";
import { loadPublicDocument } from "@/lib/share/public-document";
import { createOrRotateShare, findByToken } from "@/lib/share/repo";
import { recordPayment } from "./repo";
import { CLAIM_PAUSE_DAYS, dismissClaim, hasRecentPendingClaim, listClaims, MAX_PENDING, recordClaim, submitPaymentClaim } from "./claims";

let db: AppDb;
let sessionWorkspace: string | null = null;
let sessionUser = "pc0";
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/lib/auth/session", () => ({
  getSessionFromRequest: async () => (sessionWorkspace ? { user: { id: sessionUser, name: "U", email: `${sessionUser}@example.com` }, workspaceId: sessionWorkspace, role: "owner" } : null),
  unauthorized: () => Response.json({ error: "Your session has ended. Please sign in again." }, { status: 401 }),
}));

import { POST as paidPost } from "@/app/api/share/[token]/paid/route";
import { POST as ownerPost } from "@/app/api/invoices/[id]/payment-claims/[claimId]/route";

const realFetch = globalThis.fetch;
const fetchMock = vi.fn();
const form = { currency: "INR", lines: [{ id: "a", description: "Design work", quantity: "2", unitPrice: "10000" }], discountKind: "none", discountValue: "", taxKind: "gst_intra", gstRatePercent: "18" };
const ctx = <T>(p: T) => ({ params: Promise.resolve(p) });
const today = todayIst();
const yesterday = addDays(today, -1);
const input = (over: Partial<{ name: string; amountMinor: bigint; paidOn: string; reference: string }> = {}) => ({ name: "Ravi Laksh", amountMinor: 2360000n, paidOn: yesterday, reference: "UTR123456", ...over });
const publicCall = (token: string, body: unknown, ip = "7.7.7.7") =>
  paidPost(new Request("https://app.example.com/x", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body) }), ctx({ token }));
const ownerCall = (invoice: string, claim: string, body: unknown) =>
  ownerPost(new Request("https://app.example.com/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), ctx({ id: invoice, claimId: claim }));
const good = { name: "Ravi Laksh", amount: "23600.00", paidOn: yesterday, reference: "UTR123456", confirm: true };

describe("client 'I have paid' notices (real migrations, in-memory Postgres, stubbed Resend)", () => {
  let wi = 0;
  async function fresh() {
    wi += 1;
    sessionUser = `pc${wi}`;
    await db.insert(schema.user).values({ id: sessionUser, name: "U", email: `${sessionUser}@example.com`, emailVerified: true });
    const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: sessionUser }).returning();
    await db.insert(schema.businessProfiles).values({ workspaceId: w.id, businessName: "Studio Zero", email: "billing@studio.example" });
    return w.id;
  }
  async function invoice(w: string, opts: { status?: "draft" | "sent" | "paid" | "void"; type?: "invoice" | "quotation"; share?: boolean } = {}) {
    const type = opts.type ?? "invoice";
    const p = prepareDocument({ type, issueDate: "2026-12-01", ...(type === "invoice" ? { dueDate: "2026-12-10" } : { validUntil: "2099-01-01" }), clientName: "Sample Retail", title: "Site", notes: "", form } as never);
    if (!p.ok) throw new Error("prepare");
    const r = await createDocument(db, w, sessionUser, p.doc);
    if (!r.ok) throw new Error("create");
    const status = opts.status ?? "sent";
    if (status !== "draft") await setDocumentStatus(db, w, r.id, status === "paid" ? "sent" : status);
    let token = "";
    if (opts.share !== false && status !== "draft") {
      const made = await createOrRotateShare(db, w, r.id);
      if (made.ok) token = made.share.token;
    }
    return { id: r.id, token };
  }
  const doc = async (id: string) => (await db.select().from(schema.documents).where(eq(schema.documents.id, id)))[0];
  const payments = (id: string) => db.select().from(schema.payments).where(eq(schema.payments.documentId, id));
  const claims = (id: string) => db.select().from(schema.paymentClaims).where(eq(schema.paymentClaims.documentId, id));
  const bodies = () => fetchMock.mock.calls.map((c) => JSON.parse((c[1] as { body: string }).body));

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
  });
  beforeEach(() => {
    sessionWorkspace = null;
    process.env.RESEND_API_KEY = "re_test_key_123";
    process.env.EMAIL_FROM = "QuoteCraft <noreply@mail.example.com>";
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) => (String(url).startsWith("https://api.resend.com") ? fetchMock(String(url), init) : realFetch(url as never, init)));
  });
  afterEach(() => vi.unstubAllGlobals());

  describe("saving a notice", () => {
    it("saves it as a claim only: nothing is paid, no payment recorded, status unchanged", async () => {
      const w = await fresh();
      const inv = await invoice(w);
      const r = await submitPaymentClaim(db, inv.token, input(), null);
      expect(r.ok).toBe(true);
      expect(await claims(inv.id)).toEqual([expect.objectContaining({ status: "pending", payerName: "Ravi Laksh", amountMinor: 2360000n, currency: "INR", paidOn: yesterday, reference: "UTR123456", paymentId: null })]);
      expect((await doc(inv.id)).status).toBe("sent");
      expect(await payments(inv.id)).toHaveLength(0);
    });

    it("refuses a bad link, a draft, a quotation, the owner's own visit, and an invoice with nothing owed", async () => {
      const w = await fresh();
      expect(await submitPaymentClaim(db, "short", input(), null)).toMatchObject({ ok: false, reason: "not_found" });
      expect(await submitPaymentClaim(db, "A".repeat(43), input(), null)).toMatchObject({ ok: false, reason: "not_found" });
      const q = await invoice(w, { type: "quotation" });
      expect(await submitPaymentClaim(db, q.token, input(), null)).toMatchObject({ ok: false, reason: "not_invoice" });
      const inv = await invoice(w);
      expect(await submitPaymentClaim(db, inv.token, input(), w)).toMatchObject({ ok: false, reason: "owner" });
      const settled = await invoice(w);
      await recordPayment(db, w, sessionUser, { documentId: settled.id, amountMinor: 2360000n, paidOn: yesterday, method: "upi", note: "" });
      expect(await submitPaymentClaim(db, settled.token, input(), null)).toMatchObject({ ok: false, reason: "paid" });
      const off = await invoice(w);
      await db.update(schema.shareLinks).set({ active: false }).where(eq(schema.shareLinks.documentId, off.id));
      expect(await submitPaymentClaim(db, off.token, input(), null)).toMatchObject({ ok: false, reason: "not_found" });
      const voided = await invoice(w);
      await setDocumentStatus(db, w, voided.id, "void");
      expect(await submitPaymentClaim(db, voided.token, input(), null)).toMatchObject({ ok: false, reason: "not_found" });
    });

    it("checks the amount against the real balance, and the date", async () => {
      const w = await fresh();
      const inv = await invoice(w);
      await recordPayment(db, w, sessionUser, { documentId: inv.id, amountMinor: 1000000n, paidOn: yesterday, method: "cash", note: "" }); // 10,000 already paid; 13,600 left
      expect(await submitPaymentClaim(db, inv.token, input({ amountMinor: 2360000n }), null)).toMatchObject({ ok: false, reason: "too_much", balance: "₹13,600.00" });
      expect(await submitPaymentClaim(db, inv.token, input({ amountMinor: 0n }), null)).toMatchObject({ ok: false, reason: "bad_amount" });
      expect(await submitPaymentClaim(db, inv.token, input({ amountMinor: 1360000n, paidOn: addDays(today, 1) }), null)).toMatchObject({ ok: false, reason: "bad_date" });
      expect(await submitPaymentClaim(db, inv.token, input({ amountMinor: 1360000n, paidOn: addDays(today, -500) }), null)).toMatchObject({ ok: false, reason: "bad_date" });
      expect(await submitPaymentClaim(db, inv.token, input({ amountMinor: 1360000n, paidOn: "2026-02-30" }), null)).toMatchObject({ ok: false, reason: "bad_date" });
      expect((await submitPaymentClaim(db, inv.token, input({ amountMinor: 1360000n }), null)).ok).toBe(true); // exactly the balance
      expect((await submitPaymentClaim(db, inv.token, input({ amountMinor: 500000n, paidOn: today }), null)).ok).toBe(true); // a part payment, today
    });

    it("holds at most three waiting notices per invoice", async () => {
      const w = await fresh();
      const inv = await invoice(w);
      for (let i = 0; i < MAX_PENDING; i++) expect((await submitPaymentClaim(db, inv.token, input({ amountMinor: 100000n }), null)).ok).toBe(true);
      expect(await submitPaymentClaim(db, inv.token, input({ amountMinor: 100000n }), null)).toMatchObject({ ok: false, reason: "too_many" });
    });
  });

  describe("the public route", () => {
    it("saves the notice, tells the owner by email with everything escaped, and writes an audit entry", async () => {
      const w = await fresh();
      const inv = await invoice(w);
      const res = await publicCall(inv.token, { ...good, name: "Ravi <script>x</script>\nLaksh", amount: "23,600" });
      expect(res.status).toBe(200);
      const [c] = await claims(inv.id);
      expect(c.amountMinor).toBe(2360000n); // commas allowed, parsed by the money engine
      expect(c.payerName).not.toMatch(/\n/);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const mail = bodies()[0];
      expect(mail.to).toEqual([`${sessionUser}@example.com`]);
      expect(mail.subject).not.toMatch(/\n/);
      expect(mail.subject).toContain("says they paid");
      expect(mail.html).not.toContain("<script>");
      expect(mail.text).toContain("₹23,600.00");
      expect(mail.text).toContain("Nothing has been marked paid");
      expect(mail.text).toContain(`/invoices/${inv.id}`);
      const audit = (await db.select().from(schema.auditLog).where(eq(schema.auditLog.workspaceId, w))).map((a) => a.action);
      expect(audit).toContain("payment.claim_received");
      expect((await doc(inv.id)).status).toBe("sent");
    });

    it("is saved even when email is off or fails", async () => {
      const w = await fresh();
      const inv = await invoice(w);
      delete process.env.RESEND_API_KEY;
      expect((await publicCall(inv.token, good, "7.7.7.1")).status).toBe(200);
      process.env.RESEND_API_KEY = "re_test_key_123";
      fetchMock.mockResolvedValue(new Response('{"message":"The domain is not verified."}', { status: 403 }));
      expect((await publicCall(inv.token, good, "7.7.7.2")).status).toBe(200);
      expect(await claims(inv.id)).toHaveLength(2);
    });

    it("answers plainly to bad input and never saves it", async () => {
      const w = await fresh();
      const inv = await invoice(w);
      const bad: [object, number, RegExp][] = [
        [{ ...good, name: "R" }, 422, /full name/],
        [{ ...good, confirm: false }, 422, /tick the box/],
        [{ ...good, amount: "abc" }, 422, /number/],
        [{ ...good, amount: "" }, 422, /amount/],
        [{ ...good, amount: "99999999.00" }, 422, /more than the balance/],
        [{ ...good, paidOn: addDays(today, 3) }, 422, /future/],
        [{ ...good, reference: "x".repeat(80) }, 422, /too long/],
      ];
      for (const [body, status, msg] of bad) {
        const res = await publicCall(inv.token, body, "7.7.7.3");
        expect(res.status).toBe(status);
        expect((await res.json()).error).toMatch(msg);
      }
      expect(await claims(inv.id)).toHaveLength(0);
      expect((await publicCall("A".repeat(43), good, "7.7.7.4")).status).toBe(404);
      sessionWorkspace = w;
      const own = await publicCall(inv.token, good, "7.7.7.5");
      expect(own.status).toBe(403);
      sessionWorkspace = null;
      expect(await claims(inv.id)).toHaveLength(0);
    });

    it("is rate limited per link", async () => {
      const w = await fresh();
      const inv = await invoice(w);
      let last = 0;
      for (let i = 0; i < 12; i++) last = (await publicCall(inv.token, { ...good, name: "R" }, `8.8.8.${i}`)).status;
      expect(last).toBe(429);
    });
  });

  describe("reminders wait for the owner", () => {
    const send = (w: string, id: string) => sendInvoiceReminder(db, w, id, { to: "client@example.com", replyTo: "billing@studio.example", message: "", baseUrl: "https://app.example.com" });

    it("a waiting notice pauses reminders, dismissing frees them, and an ignored notice stops pausing after a week", async () => {
      const w = await fresh();
      const inv = await invoice(w);
      await submitPaymentClaim(db, inv.token, input(), null);
      expect(await hasRecentPendingClaim(db, w, inv.id)).toBe(true);
      const held = await send(w, inv.id);
      expect(held).toMatchObject({ ok: false, reason: "claimed" });
      expect(fetchMock).not.toHaveBeenCalled();
      const [c] = await claims(inv.id);
      expect((await dismissClaim(db, w, inv.id, c.id)).ok).toBe(true);
      expect(await send(w, inv.id)).toEqual({ ok: true });
      // An ignored notice only pauses for a few days.
      const old = await invoice(w);
      await submitPaymentClaim(db, old.token, input(), null);
      await db.update(schema.paymentClaims).set({ createdAt: new Date(Date.now() - (CLAIM_PAUSE_DAYS + 1) * 86_400_000) }).where(eq(schema.paymentClaims.documentId, old.id));
      expect(await hasRecentPendingClaim(db, w, old.id)).toBe(false);
      expect(await send(w, old.id)).toEqual({ ok: true });
    });

    it("the automatic job defers instead of sending or failing, and keeps the schedule on", async () => {
      const w = await fresh();
      const inv = await invoice(w);
      await enableAutoReminders(db, w, inv.id, { to: "client@example.com", replyTo: "billing@studio.example", baseUrl: "https://app.example.com" }, "2026-12-28");
      await db.update(schema.reminderSchedules).set({ nextRunDate: "2026-12-29" }).where(eq(schema.reminderSchedules.documentId, inv.id));
      await submitPaymentClaim(db, inv.token, input(), null);
      const sum = await runDueReminders(db, "2026-12-29");
      expect(sum).toMatchObject({ due: 1, deferred: 1, sent: 0, failed: 0, stopped: 0 });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(await getReminderSchedule(db, w, inv.id)).toMatchObject({ active: true, nextRunDate: "2026-12-30", failCount: 0 });
    });

    it("the batch and the combined reminder leave a claimed invoice out, with the reason", async () => {
      const w = await fresh();
      const [client] = await db.insert(schema.clients).values({ workspaceId: w, name: "Sample Retail", email: "client@example.com" }).returning();
      const make = async () => {
        const p = prepareDocument({ type: "invoice", issueDate: "2026-12-01", dueDate: "2026-12-10", clientName: "Sample Retail", clientId: client.id, title: "Site", notes: "", form } as never);
        if (!p.ok) throw new Error("prepare");
        const r = await createDocument(db, w, sessionUser, p.doc);
        if (!r.ok) throw new Error("create");
        await setDocumentStatus(db, w, r.id, "sent");
        const made = await createOrRotateShare(db, w, r.id);
        return { id: r.id, token: made.ok ? made.share.token : "" };
      };
      const a = await make();
      const b = await make();
      await submitPaymentClaim(db, a.token, input(), null);
      const bulk = await sendBulkReminders(db, w, sessionUser, [a.id, b.id], { replyTo: "billing@studio.example", baseUrl: "https://app.example.com" });
      expect(bulk.outcomes[0]).toMatchObject({ status: "skipped" });
      expect(JSON.stringify(bulk)).toContain("already paid");
      expect(bodies()).toHaveLength(1); // only b
      fetchMock.mockClear();
      const c = await make();
      const d2 = await make();
      await submitPaymentClaim(db, c.token, input(), null);
      const combined = await sendCombinedReminder(db, w, [c.id, d2.id], { to: "client@example.com", replyTo: "billing@studio.example", baseUrl: "https://app.example.com" });
      expect(JSON.stringify(combined)).toContain("already paid");
    });
  });

  describe("the owner deals with a notice", () => {
    async function withClaim(over: Parameters<typeof input>[0] = {}) {
      const w = await fresh();
      const inv = await invoice(w);
      await submitPaymentClaim(db, inv.token, input(over), null);
      const [c] = await claims(inv.id);
      sessionWorkspace = w;
      return { w, inv, c };
    }

    it("recording makes a real payment, links it, and the invoice becomes Paid when settled", async () => {
      const { w, inv, c } = await withClaim();
      const res = await ownerCall(inv.id, c.id, { action: "record", method: "upi" });
      expect(res.status).toBe(200);
      const [p] = await payments(inv.id);
      expect(p).toMatchObject({ amountMinor: 2360000n, paidOn: yesterday, method: "upi" });
      expect(p.note).toContain("UTR123456");
      expect(p.receiptNumber).toMatch(/^RCT-/);
      expect((await claims(inv.id))[0]).toMatchObject({ status: "recorded", paymentId: p.id });
      expect((await doc(inv.id)).status).toBe("paid");
      expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.workspaceId, w))).map((a) => a.action)).toContain("payment.claim_recorded");
    });

    it("a double click records one payment, not two", async () => {
      const { inv, c } = await withClaim({ amountMinor: 1000000n });
      const [a, b] = await Promise.all([ownerCall(inv.id, c.id, { action: "record" }), ownerCall(inv.id, c.id, { action: "record" })]);
      expect([a.status, b.status].sort()).toEqual([200, 409]);
      expect(await payments(inv.id)).toHaveLength(1);
    });

    it("dismissing records nothing and lets reminders resume", async () => {
      const { w, inv, c } = await withClaim();
      expect((await ownerCall(inv.id, c.id, { action: "dismiss" })).status).toBe(200);
      expect((await claims(inv.id))[0].status).toBe("dismissed");
      expect(await payments(inv.id)).toHaveLength(0);
      expect(await hasRecentPendingClaim(db, w, inv.id)).toBe(false);
      expect((await ownerCall(inv.id, c.id, { action: "dismiss" })).status).toBe(409); // already dealt with
      expect((await ownerCall(inv.id, c.id, { action: "record" })).status).toBe(409);
    });

    it("if the invoice now owes less than claimed, it is not recorded and the notice stays waiting", async () => {
      const { w, inv, c } = await withClaim();
      await recordPayment(db, w, sessionUser, { documentId: inv.id, amountMinor: 1000000n, paidOn: yesterday, method: "cash", note: "" }); // owner already recorded 10,000
      const res = await ownerCall(inv.id, c.id, { action: "record" });
      expect(res.status).toBe(409);
      expect((await res.json()).error).toMatch(/smaller amount, or dismiss the notice/);
      expect((await claims(inv.id))[0].status).toBe("pending");
      expect(await payments(inv.id)).toHaveLength(1);
    });

    it("needs a session, valid ids, a valid action, and never reaches another workspace's notice", async () => {
      const { inv, c } = await withClaim();
      expect((await ownerCall(inv.id, c.id, { action: "nope" })).status).toBe(422);
      expect((await ownerCall("not-an-id", c.id, { action: "dismiss" })).status).toBe(404);
      expect((await ownerCall(inv.id, "3f0c2a52-9b1e-4c1e-8f6f-1d2b3c4d5e6f", { action: "dismiss" })).status).toBe(404);
      const other = await invoice(await (async () => { const w2 = await fresh(); sessionWorkspace = w2; return w2; })());
      expect((await ownerCall(inv.id, c.id, { action: "dismiss" })).status).toBe(404); // signed in as someone else now
      expect((await ownerCall(other.id, c.id, { action: "dismiss" })).status).toBe(404);
      expect((await claims(inv.id))[0].status).toBe("pending");
      sessionWorkspace = null;
      expect((await ownerCall(inv.id, c.id, { action: "dismiss" })).status).toBe(401);
    });

    it("recordClaim and dismissClaim are scoped to the workspace and the invoice", async () => {
      const { w, inv, c } = await withClaim();
      const w2 = await fresh();
      expect(await recordClaim(db, w2, sessionUser, inv.id, c.id)).toMatchObject({ ok: false, reason: "not_found" });
      expect(await dismissClaim(db, w2, inv.id, c.id)).toMatchObject({ ok: false, reason: "not_found" });
      expect((await listClaims(db, w2, inv.id))).toHaveLength(0);
      expect((await listClaims(db, w, inv.id))).toHaveLength(1);
    });
  });

  describe("what each side sees", () => {
    it("the shared page offers the notice only for a Sent invoice with money owed, and shows it waiting afterwards", async () => {
      const w = await fresh();
      const inv = await invoice(w);
      const load = async (token: string) => loadPublicDocument((await findByToken(db, token))!);
      const before = await load(inv.token);
      expect(before?.paidNotice).toMatchObject({ balanceInput: "23600.00", today, waiting: false });
      await submitPaymentClaim(db, inv.token, input(), null);
      expect((await load(inv.token))?.paidNotice?.waiting).toBe(true);
      const settled = await invoice(w);
      await recordPayment(db, w, sessionUser, { documentId: settled.id, amountMinor: 2360000n, paidOn: yesterday, method: "upi", note: "" });
      expect((await load(settled.token))?.paidNotice).toBeUndefined();
      const q = await invoice(w, { type: "quotation" });
      expect((await load(q.token))?.paidNotice).toBeUndefined();
    });

    it("the client page says it only sends a note, and never says the payment was received", async () => {
      const w = await fresh();
      const inv = await invoice(w);
      const pub = (await loadPublicDocument((await findByToken(db, inv.token))!))!;
      const html = renderToStaticMarkup(createElement(PublicDocumentView, { doc: pub, token: inv.token, beacon: false })).replace(/<!-- -->/g, "");
      expect(html).toContain("Already paid?");
      expect(html).toContain("I have paid");
      expect(html).toContain("they check their own account and mark the invoice paid themselves");
      const form = renderToStaticMarkup(createElement(PaidNotice, { token: "t", sellerName: "Studio Zero", balance: "₹23,600.00", balanceInput: "23600.00", today, waiting: false, preview: true })).replace(/<!-- -->/g, "");
      for (const part of ["Your name", "Amount you paid", "Date you paid", "UPI or bank reference (optional)", "I confirm that I have made this payment", "Send notice"]) expect(form).toContain(part);
      const waiting = renderToStaticMarkup(createElement(PaidNotice, { token: "t", sellerName: "Studio Zero", balance: "₹23,600.00", balanceInput: "23600.00", today, waiting: true })).replace(/<!-- -->/g, "");
      expect(waiting).toContain("Payment notice sent");
      expect(waiting).toContain("once they see the money");
      expect(waiting).not.toMatch(/received|paid in full/i);
    });

    it("the owner's panel says it is only their word, and lists recorded and dismissed ones quietly", () => {
      const claim = (over: object) => ({ id: "c1", status: "pending" as const, payerName: "Ravi", amount: "₹23,600.00", amountInput: "23600.00", paidOn: "27 Dec 2026", sentOn: "28 Dec 2026", reference: "UTR1", ...over });
      const html = renderToStaticMarkup(createElement(PaymentClaimsForm, { invoiceId: "i", claims: [claim({}), claim({ id: "c2", status: "recorded" }), claim({ id: "c3", status: "dismissed" })] })).replace(/<!-- -->/g, "");
      for (const part of ["Your client says they paid", "only their word", "nothing is marked paid yet", "Record payment", "Amount received", "value=\"23600.00\"", "It did not arrive", "Reference: <span class=\"[overflow-wrap:anywhere]\">UTR1</span>", "Recorded: Ravi", "Dismissed: Ravi", "paused for a few days"]) expect(html).toContain(part);
    });

    it("the owner email names the amount and says it is only their word", () => {
      const m = paidNoticeEmailMessage({ payerName: "Ravi", clientName: "Sample Retail\nLtd", number: "INV-1", amount: "₹23,600.00", paidOn: "27 Dec 2026", reference: "UTR1", url: "https://app.example.com/invoices/x" });
      expect(m.subject).toBe("Sample Retail Ltd says they paid invoice INV-1");
      expect(m.text).toContain("Their reference: UTR1");
      expect(m.html).toContain("Open the invoice");
    });
  });

  it("the data export includes the notices", async () => {
    const w = await fresh();
    const inv = await invoice(w);
    await submitPaymentClaim(db, inv.token, input(), null);
    const out = (await exportAccountData(db, w, sessionUser)) as unknown as { paymentClaims: { payerName: string; status: string }[] };
    expect(out.paymentClaims).toEqual([expect.objectContaining({ payerName: "Ravi Laksh", status: "pending" })]);
  });
});
