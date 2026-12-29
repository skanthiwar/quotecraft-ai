import { createHmac } from "node:crypto";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import { createDocument, setDocumentStatus } from "@/lib/documents/repo";
import { prepareDocument } from "@/lib/documents/prepare";
import { createOrRotateShare } from "@/lib/share/repo";
import { shareMessage, type ShareMessageSeed } from "@/lib/share/share-message";
import { ShareLinkPanel } from "@/components/share/share-link-panel";
import { connectGateway, getGatewayStatus, handleGatewayWebhook, listGatewayPayments, startPayNow } from "./gateway";
import { receivedThisMonth } from "./received";
import { listPayments } from "./repo";

let db: AppDb;
let sessionWorkspace: string | null = null;
let sessionUser = "s20";
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/lib/auth/session", () => ({
  getSessionFromRequest: async () => (sessionWorkspace ? { user: { id: sessionUser, name: "U", email: `${sessionUser}@example.com` }, workspaceId: sessionWorkspace, role: "owner" } : null),
  unauthorized: () => Response.json({ error: "Your session has ended. Please sign in again." }, { status: 401 }),
}));
import { PUT as settingsPut } from "@/app/api/settings/gateway/route";

const KEY_ID = "rzp_test_AbCdEfGh1234";
const KEY_SECRET = "super-secret-key-value-9876";
const realFetch = globalThis.fetch;
const rzp = vi.fn();
const resend = vi.fn();
const form = { currency: "INR", lines: [{ id: "a", description: "Design work", quantity: "2", unitPrice: "10000" }], discountKind: "none", discountValue: "", taxKind: "gst_intra", gstRatePercent: "18" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });

describe("small batch 2 (real migrations, in-memory Postgres, stubbed Razorpay and Resend)", () => {
  let n = 0;
  async function owner(opts: { clientEmail?: string | null } = {}) {
    n += 1;
    sessionUser = `s2${n}`;
    await db.insert(schema.user).values({ id: sessionUser, name: "U", email: `${sessionUser}@example.com`, emailVerified: true });
    const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: sessionUser }).returning();
    await db.insert(schema.businessProfiles).values({ workspaceId: w.id, businessName: "Studio Zero", email: "billing@studio.example" });
    const [c] = await db.insert(schema.clients).values({ workspaceId: w.id, name: "Sample Retail", email: opts.clientEmail === undefined ? "ap@sampleretail.example" : opts.clientEmail }).returning();
    sessionWorkspace = w.id;
    return { ws: w.id, user: sessionUser, clientId: c.id };
  }
  async function invoice(o: { ws: string; user: string; clientId: string }) {
    const p = prepareDocument({ type: "invoice", issueDate: "2026-12-01", dueDate: "2026-12-30", clientId: o.clientId, clientName: "Sample Retail", title: "Site", notes: "", form } as never);
    if (!p.ok) throw new Error("prepare");
    const r = await createDocument(db, o.ws, o.user, p.doc);
    if (!r.ok) throw new Error("create");
    await setDocumentStatus(db, o.ws, r.id, "sent");
    await db.update(schema.documents).set({ clientId: o.clientId }).where(eq(schema.documents.id, r.id));
    const sh = await createOrRotateShare(db, o.ws, r.id);
    if (!sh.ok) throw new Error("share");
    return { id: r.id, token: sh.share.token as string };
  }
  async function paidViaWebhook(o: { ws: string; user: string; clientId: string }, autoReceipt: boolean) {
    const c = await connectGateway(db, o.ws, o.user, { keyId: KEY_ID, keySecret: KEY_SECRET });
    if (!c.ok) throw new Error("connect");
    if (autoReceipt) await db.update(schema.paymentGateways).set({ autoReceipt: true }).where(eq(schema.paymentGateways.workspaceId, o.ws));
    const inv = await invoice(o);
    await startPayNow(db, inv.token, "https://app.example.com");
    const [row] = await listGatewayPayments(db, o.ws, inv.id);
    const body = JSON.stringify({ event: "payment_link.paid", payload: { payment_link: { entity: { id: row.linkId, amount_paid: 2360000 } }, payment: { entity: { id: "pay_1", method: "upi" } } } });
    const sig = createHmac("sha256", c.webhookSecret).update(body).digest("hex");
    const res = await handleGatewayWebhook(db, c.hookToken, body, sig, "2026-12-29");
    return { inv, res, body, sig, hook: c.hookToken };
  }

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
  });
  beforeEach(() => {
    process.env.GATEWAY_ENCRYPTION_KEY = "test-encryption-key-that-is-long-enough-1234";
    process.env.RESEND_API_KEY = "re_test_key_123";
    process.env.EMAIL_FROM = "QuoteCraft <noreply@mail.example.com>";
    rzp.mockReset();
    resend.mockReset();
    let k = 0;
    rzp.mockImplementation(async (url: string) => (url.includes("count=1") ? json({ items: [] }) : (k += 1, json({ id: `plink_${n}_${k}`, short_url: `https://rzp.io/i/p${n}${k}` }))));
    resend.mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      if (u.startsWith("https://api.razorpay.com")) return rzp(u, init);
      if (u.startsWith("https://api.resend.com")) return resend(u, init);
      return realFetch(url as never, init);
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  describe("1. automatic receipt for online payments (opt-in)", () => {
    it("is OFF by default: the payment is recorded and nothing is emailed", async () => {
      const o = await owner();
      const r = await paidViaWebhook(o, false);
      expect(r.res).toMatchObject({ ok: true, outcome: "recorded" });
      expect(resend).not.toHaveBeenCalled();
      expect((await getGatewayStatus(db, o.ws)).autoReceipt).toBe(false);
    });
    it("when on, emails the client's SAVED address with the receipt attached, and tells the owner", async () => {
      const o = await owner();
      const r = await paidViaWebhook(o, true);
      expect(r.res).toMatchObject({ outcome: "recorded" });
      expect(resend).toHaveBeenCalledTimes(1);
      const mail = JSON.parse((resend.mock.calls[0][1] as { body: string }).body);
      expect(mail.to).toEqual(["ap@sampleretail.example"]);
      expect(mail.reply_to).toBe("billing@studio.example");
      expect(mail.subject).toMatch(/^Payment received: receipt RCT-/);
      expect(mail.attachments?.[0]?.filename).toMatch(/^receipt-RCT-.*\.pdf$/);
      const [row] = await listGatewayPayments(db, o.ws, r.inv.id);
      expect(row.note).toBe("Receipt emailed to ap@sampleretail.example.");
      const log = await db.select().from(schema.documentEmails).where(eq(schema.documentEmails.documentId, r.inv.id));
      expect(log).toHaveLength(1);
      expect(log[0]).toMatchObject({ kind: "receipt", status: "sent", toEmail: "ap@sampleretail.example" });
    });
    it("a replayed webhook never sends a second receipt", async () => {
      const o = await owner();
      const r = await paidViaWebhook(o, true);
      expect(await handleGatewayWebhook(db, r.hook, r.body, r.sig, "2026-12-29")).toMatchObject({ outcome: "duplicate" });
      expect(resend).toHaveBeenCalledTimes(1);
    });
    it("no saved client email: payment still recorded, nothing sent, owner told why", async () => {
      const o = await owner({ clientEmail: null });
      const r = await paidViaWebhook(o, true);
      expect(r.res).toMatchObject({ outcome: "recorded" });
      expect(resend).not.toHaveBeenCalled();
      expect((await listGatewayPayments(db, o.ws, r.inv.id))[0].note).toContain("no saved email address");
    });
    it("an email failure never undoes the payment and is explained", async () => {
      resend.mockResolvedValue(new Response(JSON.stringify({ message: "nope" }), { status: 500 }));
      const o = await owner();
      const r = await paidViaWebhook(o, true);
      expect(r.res).toMatchObject({ ok: true, outcome: "recorded" });
      expect(await listPayments(db, o.ws, r.inv.id)).toHaveLength(1);
      expect((await listGatewayPayments(db, o.ws, r.inv.id))[0]).toMatchObject({ status: "paid" });
      expect((await listGatewayPayments(db, o.ws, r.inv.id))[0].note).toContain("did not go out");
    });
    it("without email set up it says so instead of failing", async () => {
      delete process.env.RESEND_API_KEY;
      const o = await owner();
      const r = await paidViaWebhook(o, true);
      expect(r.res).toMatchObject({ outcome: "recorded" });
      expect((await listGatewayPayments(db, o.ws, r.inv.id))[0].note).toContain("email is not set up");
    });
    it("the switch: needs a sign-in, needs a connection, and is kept when keys are replaced", async () => {
      const o = await owner();
      const put = (body: unknown) => settingsPut(new Request("https://app.example.com/api/settings/gateway", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
      expect((await put({ autoReceipt: true })).status).toBe(404); // not connected yet
      await connectGateway(db, o.ws, o.user, { keyId: KEY_ID, keySecret: KEY_SECRET });
      sessionWorkspace = null;
      expect((await put({ autoReceipt: true })).status).toBe(401);
      sessionWorkspace = o.ws;
      expect((await put({ autoReceipt: true })).status).toBe(200);
      expect((await getGatewayStatus(db, o.ws)).autoReceipt).toBe(true);
      await connectGateway(db, o.ws, o.user, { keyId: KEY_ID, keySecret: KEY_SECRET }); // new keys
      expect((await getGatewayStatus(db, o.ws)).autoReceipt).toBe(true);
      expect((await put({ nonsense: 1 })).status).toBe(422);
    });
  });

  describe("2. copy message with link", () => {
    const seed = (over: Partial<ShareMessageSeed> = {}): ShareMessageSeed => ({ kind: "invoice", number: "INV-2026-0042", clientName: "Sample Retail", business: "Studio Zero", amount: "₹23,600.00", date: "30 Dec 2026", overdueDays: 0, canRemind: true, ...over });
    const url = "https://app.example.com/share/abc";
    it("writes a short, plain message for each document kind", () => {
      expect(shareMessage(seed(), url)).toBe("Hi Sample Retail,\n\nHere is invoice INV-2026-0042 from Studio Zero for ₹23,600.00, due on 30 Dec 2026.\nYou can view and download it here: https://app.example.com/share/abc\n\nThank you!");
      expect(shareMessage(seed({ kind: "quotation", number: "QT-1", date: "10 Jan 2027" }), url)).toContain("Here is our quotation QT-1 for ₹23,600.00, valid until 10 Jan 2027.");
      expect(shareMessage(seed({ kind: "credit_note", number: "CN-1", date: null }), url)).toContain("Here is credit note CN-1 from Studio Zero for ₹23,600.00.");
      expect(shareMessage(seed({ kind: "proposal", number: null, amount: null, date: null }), url)).toContain("Here is our proposal from Studio Zero.");
      expect(shareMessage(seed({ number: null, amount: null, date: null }), url)).toContain("Here is the invoice from Studio Zero.");
    });
    it("the reminder wording is polite, says what is owed, and never threatens", () => {
      const late = shareMessage(seed({ overdueDays: 18 }), url, "remind");
      expect(late).toContain("A gentle reminder about invoice INV-2026-0042 from Studio Zero: ₹23,600.00 is still to be paid. It was due on 30 Dec 2026.");
      expect(late).toContain("If you have already paid, thank you");
      expect(shareMessage(seed({ overdueDays: 0 }), url, "remind")).toContain("It is due on 30 Dec 2026.");
      expect(late).not.toMatch(/legal|penalt|interest|fee|court|final/i);
      // a reminder is only for an invoice that still has a balance
      expect(shareMessage(seed({ canRemind: false }), url, "remind")).toContain("Here is invoice");
      expect(shareMessage(seed({ kind: "quotation" }), url, "remind")).toContain("Here is our quotation");
    });
    it("a typed name cannot add lines or scripts", () => {
      const m = shareMessage(seed({ clientName: "Evil\r\nLine <b>x</b>", business: "A\nB", number: "N\n1" }), url);
      expect(m.split("\n")).toHaveLength(6);
      expect(m).not.toMatch(/\r/);
    });
    it("the panel shows the buttons: reminder only when there is a balance", () => {
      const share = { active: true, token: "t".repeat(43), viewCount: 0, firstViewedAt: null, lastViewedAt: null };
      const withBalance = renderToStaticMarkup(createElement(ShareLinkPanel, { documentId: "d", share, issued: true, message: seed() }));
      expect(withBalance).toContain("Copy message with link");
      expect(withBalance).toContain("Copy reminder message");
      expect(withBalance).toContain("You send it yourself");
      const paid = renderToStaticMarkup(createElement(ShareLinkPanel, { documentId: "d", share, issued: true, message: seed({ canRemind: false }) }));
      expect(paid).toContain("Copy message with link");
      expect(paid).not.toContain("Copy reminder message");
      expect(renderToStaticMarkup(createElement(ShareLinkPanel, { documentId: "d", share, issued: true }))).not.toContain("Copy message with link");
    });
  });

  describe("3. money received this month", () => {
    async function pay(ws: string, documentId: string, amountMinor: bigint, paidOn: string, receipt: string) {
      const [r] = await db.insert(schema.payments).values({ workspaceId: ws, documentId, receiptNumber: receipt, amountMinor, paidOn, method: "upi" }).returning();
      return r.id;
    }
    it("adds up this month's rupee payments, splits online from manual, and ignores other months", async () => {
      const o = await owner();
      const inv = await invoice(o);
      await pay(o.ws, inv.id, 1_000_000n, "2026-12-03", "R-1");
      const online = await pay(o.ws, inv.id, 500_000n, "2026-12-20", "R-2");
      await db.insert(schema.gatewayPayments).values({ workspaceId: o.ws, documentId: inv.id, linkId: `pl_${n}`, referenceId: `qc_${n}`, shortUrl: "https://rzp.io/x", amountMinor: 500_000n, status: "paid", recordedPaymentId: online });
      await pay(o.ws, inv.id, 99_000n, "2026-11-30", "R-3"); // last month
      await pay(o.ws, inv.id, 77_000n, "2027-01-01", "R-4"); // next month
      const r = await receivedThisMonth(db, o.ws, "2026-12-29");
      expect(r).toMatchObject({ count: 2, total: 1_500_000n, online: 500_000n, manual: 1_000_000n, hasOtherCurrency: false, monthLabel: "December 2026" });
    });
    it("handles month ends, February and an empty month", async () => {
      const o = await owner();
      const inv = await invoice(o);
      await pay(o.ws, inv.id, 100n, "2027-02-28", "R-5");
      await pay(o.ws, inv.id, 200n, "2027-03-01", "R-6");
      expect((await receivedThisMonth(db, o.ws, "2027-02-10")).total).toBe(100n);
      expect((await receivedThisMonth(db, o.ws, "2027-03-31")).total).toBe(200n);
      expect(await receivedThisMonth(db, o.ws, "2027-05-05")).toMatchObject({ count: 0, total: 0n, online: 0n, manual: 0n });
    });
    it("never adds other currencies into rupees, and only counts this workspace", async () => {
      const a = await owner();
      const usd = prepareDocument({ type: "invoice", issueDate: "2026-12-01", dueDate: "2026-12-30", clientName: "X", title: "T", notes: "", form: { ...form, currency: "USD" } } as never);
      if (!usd.ok) throw new Error("p");
      const u = await createDocument(db, a.ws, a.user, usd.doc);
      if (!u.ok) throw new Error("c");
      await pay(a.ws, u.id, 5_000n, "2026-12-05", "R-7");
      const inv = await invoice(a);
      await pay(a.ws, inv.id, 300n, "2026-12-05", "R-8");
      expect(await receivedThisMonth(db, a.ws, "2026-12-29")).toMatchObject({ total: 300n, hasOtherCurrency: true });
      const b = await owner();
      expect(await receivedThisMonth(db, b.ws, "2026-12-29")).toMatchObject({ count: 0, total: 0n, hasOtherCurrency: false });
    });
  });
});

import { ReceivedCard } from "@/components/documents/received-card";
describe("the received card", () => {
  const base = { count: 2, total: 1_500_000n, online: 500_000n, manual: 1_000_000n, hasOtherCurrency: false, monthLabel: "December 2026" };
  it("shows the month, the total and the split, honestly", () => {
    const html = renderToStaticMarkup(createElement(ReceivedCard, { received: base })).replace(/<!-- -->/g, "");
    for (const part of ["Received in December 2026", "₹15,000.00", "2 payments", "₹5,000.00 paid online", "₹10,000.00 recorded by you"]) expect(html).toContain(part);
    expect(html).not.toContain("other currencies");
  });
  it("an empty month and other currencies are said plainly", () => {
    const empty = renderToStaticMarkup(createElement(ReceivedCard, { received: { ...base, count: 0, total: 0n, online: 0n, manual: 0n, hasOtherCurrency: true } }));
    expect(empty).toContain("No payments recorded this month yet");
    expect(empty).toContain("other currencies are not included");
  });
});
