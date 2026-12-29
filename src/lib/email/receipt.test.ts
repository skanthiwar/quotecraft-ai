import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import { createDocument, setDocumentStatus } from "@/lib/documents/repo";
import { prepareDocument } from "@/lib/documents/prepare";
import { deletePayment, recordPayment } from "@/lib/payments/repo";

let db: AppDb;
let sessionWorkspace: string | null = null;
let sessionUser = "rr0";
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("@/lib/auth/session", () => ({
  getSessionFromRequest: async () => (sessionWorkspace ? { user: { id: sessionUser, name: "U", email: "u@example.com" }, workspaceId: sessionWorkspace, role: "owner" } : null),
  unauthorized: () => Response.json({ error: "Your session has ended. Please sign in again." }, { status: 401 }),
}));

import { POST } from "@/app/api/invoices/[id]/payments/[paymentId]/receipt/email/route";
import { GET as receiptGet } from "@/app/api/invoices/[id]/payments/[paymentId]/receipt/route";
import { DAILY_EMAIL_CAP, emailsSentToday, listDocumentEmails } from "./document-mail-service";
import { receiptEmailMessage } from "./receipt-email";
import { listSentReceipts } from "./receipt-service";
import { listReminders } from "./reminder-service";

const realFetch = globalThis.fetch;
const fetchMock = vi.fn();
const form = { currency: "INR", lines: [{ id: "a", description: "Design work", quantity: "2", unitPrice: "10000" }], discountKind: "none", discountValue: "", taxKind: "gst_intra", gstRatePercent: "18" };
const ctx = (id: string, paymentId: string) => ({ params: Promise.resolve({ id, paymentId }) });
const post = (body: unknown) => new Request("https://app.example.com/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const good = { to: "Client@Example.com", replyTo: "billing@samplestudio.example", message: "Thank you!" };

const base = { businessName: "Sample Studio", clientName: "Sample Retail", receiptNumber: "RCT-2026-0001", invoiceLabel: "Invoice INV-2026-0042", amount: "₹10,000.00", paidOn: "28 Dec 2026", methodLabel: "UPI", balanceAfter: "₹13,600.00" as string | null, message: "", replyTo: "billing@samplestudio.example" };

describe("the receipt email", () => {
  it("confirms what was received and what is still owed", () => {
    const m = receiptEmailMessage(base);
    expect(m.subject).toBe("Payment received: receipt RCT-2026-0001 from Sample Studio");
    for (const part of ["Hi Sample Retail,", "₹10,000.00", "28 Dec 2026", "Invoice INV-2026-0042", "still to be paid on this invoice is ₹13,600.00", "billing@samplestudio.example"]) expect(m.text).toContain(part);
    expect(m.html).toContain("Balance due");
  });
  it("says paid in full when nothing is left", () => {
    const m = receiptEmailMessage({ ...base, balanceAfter: null });
    expect(m.text).toContain("paid in full");
    expect(m.text).not.toContain("Balance due");
    expect(m.html).toContain("Paid in full");
  });
  it("escapes what a user typed and keeps the subject on one line", () => {
    const m = receiptEmailMessage({ ...base, businessName: "Evil <script>x</script>\r\nBcc: a@b.c", clientName: "<img src=x onerror=1>", message: "<b>hi</b>\r\nBcc: spy@example.com" });
    expect(m.html).not.toContain("<script>");
    expect(m.html).not.toContain("<img src=x");
    expect(m.html).toContain("&lt;b&gt;hi&lt;/b&gt;");
    expect(m.subject).not.toMatch(/[\r\n<>]/);
  });
});

describe("POST /api/invoices/[id]/payments/[paymentId]/receipt/email (real migrations, in-memory Postgres, stubbed Resend)", () => {
  const ws: string[] = [];
  let n = 0;

  /** A fresh invoice with one payment of 10,000 against 23,600, in its own workspace. */
  async function setup(opts: { status?: "sent" | "void" } = {}) {
    const i = n++;
    const w = ws[i % ws.length];
    const p = prepareDocument({ type: "invoice", issueDate: "2020-01-01", dueDate: "2020-01-15", clientName: "Sample Retail <b>", title: "Site", notes: "", form } as never);
    if (!p.ok) throw new Error("prepare");
    const r = await createDocument(db, w, `rr${i % ws.length}`, p.doc);
    if (!r.ok) throw new Error("create");
    await setDocumentStatus(db, w, r.id, "sent");
    const pay = await recordPayment(db, w, `rr${i % ws.length}`, { documentId: r.id, amountMinor: 1000000n, paidOn: "2026-12-28", method: "upi", note: "" });
    if (!pay.ok) throw new Error("pay");
    if (opts.status === "void") await setDocumentStatus(db, w, r.id, "void");
    sessionWorkspace = w;
    sessionUser = `rr${i % ws.length}`;
    return { w, invoiceId: r.id, paymentId: pay.id };
  }

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    for (let i = 0; i < 12; i++) {
      await db.insert(schema.user).values({ id: `rr${i}`, name: "U", email: `rr${i}@example.com`, emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: `rr${i}` }).returning();
      await db.insert(schema.businessProfiles).values({ workspaceId: w.id, businessName: "Studio Zero" });
      ws.push(w.id);
    }
  });
  beforeEach(() => {
    process.env.RESEND_API_KEY = "re_test_key_123";
    process.env.EMAIL_FROM = "QuoteCraft <noreply@mail.example.com>";
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) => (String(url).startsWith("https://api.resend.com") ? fetchMock(String(url), init) : realFetch(url as never, init)));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("sends the receipt with the PDF attached, figures from saved records, and logs it against the payment", async () => {
    const s = await setup();
    const res = await POST(post(good), ctx(s.invoiceId, s.paymentId));
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const sent = JSON.parse((fetchMock.mock.calls[0][1] as { body: string }).body);
    expect(sent.to).toEqual(["client@example.com"]);
    expect(sent.reply_to).toBeDefined();
    expect(sent.subject).toMatch(/^Payment received: receipt RCT-/);
    expect(sent.text).toContain("₹10,000.00");
    expect(sent.text).toContain("still to be paid on this invoice is ₹13,600.00"); // 23,600 - 10,000
    expect(sent.html).not.toContain("<b>");
    expect(sent.attachments).toHaveLength(1);
    expect(sent.attachments[0].filename).toMatch(/^receipt-RCT-.*\.pdf$/);
    expect(Buffer.from(sent.attachments[0].content, "base64").subarray(0, 5).toString()).toBe("%PDF-");

    const sentMap = await listSentReceipts(db, s.w, s.invoiceId);
    expect(sentMap.get(s.paymentId)?.toEmail).toBe("client@example.com");
    // receipts do not show up as document emails or reminders, but they do count toward the daily cap
    expect(await listDocumentEmails(db, s.w, s.invoiceId)).toEqual([]);
    expect(await listReminders(db, s.w, s.invoiceId)).toEqual([]);
    expect(await emailsSentToday(db, s.w)).toBe(1);
    const audit = await db.select().from(schema.auditLog).where(eq(schema.auditLog.targetId, s.invoiceId));
    expect(audit.map((a) => a.action)).toContain("email.receipt");
  });

  it("says paid in full after the last payment, and the receipt can be sent again", async () => {
    const s = await setup();
    const rest = await recordPayment(db, s.w, "rr0", { documentId: s.invoiceId, amountMinor: 1360000n, paidOn: "2026-12-29", method: "bank_transfer", note: "" });
    if (!rest.ok) throw new Error("pay2");
    expect((await POST(post(good), ctx(s.invoiceId, rest.id))).status).toBe(200);
    expect(JSON.parse((fetchMock.mock.calls[0][1] as { body: string }).body).text).toContain("paid in full");
    expect((await POST(post({ ...good, to: "other@example.com" }), ctx(s.invoiceId, rest.id))).status).toBe(200);
    expect((await listSentReceipts(db, s.w, s.invoiceId)).get(rest.id)?.toEmail).toBe("other@example.com"); // newest wins
  });

  it("refuses without a session, for someone else's invoice, for a bad id, and for a cancelled invoice", async () => {
    const s = await setup();
    sessionWorkspace = null;
    expect((await POST(post(good), ctx(s.invoiceId, s.paymentId))).status).toBe(401);
    sessionWorkspace = ws[11];
    sessionUser = "rr11";
    expect((await POST(post(good), ctx(s.invoiceId, s.paymentId))).status).toBe(404);
    expect((await POST(post(good), ctx("nope", s.paymentId))).status).toBe(404);
    expect((await POST(post(good), ctx(s.invoiceId, "00000000-0000-4000-8000-000000000000"))).status).toBe(404);
    const v = await setup({ status: "void" });
    const res = await POST(post(good), ctx(v.invoiceId, v.paymentId));
    expect(res.status).toBe(422);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("validates the addresses and the note, and refuses when email is not configured", async () => {
    const s = await setup();
    for (const [body, text] of [[{ ...good, to: "nope" }, "client"], [{ ...good, replyTo: "nope" }, "replies"], [{ ...good, message: "x".repeat(601) }, "too long"]] as const) {
      const res = await POST(post(body), ctx(s.invoiceId, s.paymentId));
      expect(res.status).toBe(422);
      expect((await res.json()).error).toContain(text);
    }
    delete process.env.RESEND_API_KEY;
    expect((await POST(post(good), ctx(s.invoiceId, s.paymentId))).status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a failed send is logged as failed in plain words, never shows as sent, and returns the plain message", async () => {
    const s = await setup();
    fetchMock.mockResolvedValue(new Response('{"message":"secret provider detail"}', { status: 500 }));
    const res = await POST(post(good), ctx(s.invoiceId, s.paymentId));
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(await res.json())).not.toContain("secret provider detail");
    expect((await listSentReceipts(db, s.w, s.invoiceId)).size).toBe(0);
    const rows = await db.select().from(schema.documentEmails).where(and(eq(schema.documentEmails.documentId, s.invoiceId), eq(schema.documentEmails.kind, "receipt")));
    expect(rows[0].status).toBe("failed");
    expect(rows[0].error).not.toContain("secret provider detail");
    expect(await emailsSentToday(db, s.w)).toBe(0);
  });

  it("stops at the daily cap", async () => {
    const s = await setup();
    await db.insert(schema.documentEmails).values(Array.from({ length: DAILY_EMAIL_CAP }, () => ({ workspaceId: s.w, documentId: s.invoiceId, toEmail: "x@example.com", status: "sent" as const })));
    const res = await POST(post(good), ctx(s.invoiceId, s.paymentId));
    expect(res.status).toBe(429);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("deleting the payment keeps the log row but unlinks it, and the receipt PDF route still works", async () => {
    const s = await setup();
    const pdf = await receiptGet(new Request("https://app.example.com/x"), ctx(s.invoiceId, s.paymentId));
    expect(pdf.status).toBe(200);
    expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");
    await POST(post(good), ctx(s.invoiceId, s.paymentId));
    expect(await deletePayment(db, s.w, s.invoiceId, s.paymentId)).toBe(true);
    const rows = await db.select().from(schema.documentEmails).where(eq(schema.documentEmails.documentId, s.invoiceId));
    expect(rows).toHaveLength(1);
    expect(rows[0].paymentId).toBeNull();
    expect((await receiptGet(new Request("https://app.example.com/x"), ctx(s.invoiceId, s.paymentId))).status).toBe(404);
  });
});
