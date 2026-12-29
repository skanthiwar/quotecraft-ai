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
import { recordPayment } from "@/lib/payments/repo";
import { unpaidInvoices } from "@/lib/reports/overdue";
import { setShareActive } from "./test-helpers";

let db: AppDb;
let sessionWorkspace: string | null = null;
let sessionUser = "cb0";
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/lib/auth/session", () => ({
  getSessionFromRequest: async () => (sessionWorkspace ? { user: { id: sessionUser, name: "U", email: "u@example.com" }, workspaceId: sessionWorkspace, role: "owner" } : null),
  unauthorized: () => Response.json({ error: "x" }, { status: 401 }),
}));

import { POST } from "@/app/api/reports/overdue/remind/route";
import { BulkReminderForm } from "@/components/reports/bulk-reminder-form";
import { combinedReminderMessage } from "./combined-reminder-email";
import { DAILY_EMAIL_CAP, emailsSentToday } from "./document-mail-service";
import { sendBulkReminders } from "./bulk-reminders";
import { sendCombinedReminder } from "./combined-reminder";
import { listReminders } from "./reminder-service";

const realFetch = globalThis.fetch;
const fetchMock = vi.fn();
const mkForm = (unit: string, currency = "INR") => ({ currency, lines: [{ id: "a", description: "Design work", quantity: "1", unitPrice: unit }], discountKind: "none", discountValue: "", taxKind: "none", gstRatePercent: "" });
const input = { replyTo: "billing@samplestudio.example", baseUrl: "https://app.example.com" };
const post = (body: unknown) => new Request("https://app.example.com/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("the combined reminder email", () => {
  const base = {
    businessName: "Sample Studio",
    clientName: "Sample Retail",
    replyTo: "billing@samplestudio.example",
    total: "₹15,000.00",
    items: [
      { label: "INV-2026-0001", balance: "₹10,000.00", dueLabel: "1 Jan 2026", daysOverdue: 12, url: "https://app.example.com/share/aaa" },
      { label: "INV-2026-0002", balance: "₹5,000.00", dueLabel: null, daysOverdue: 0, url: "https://app.example.com/share/bbb" },
    ],
  };
  it("lists every invoice with its own link and the total, and says where replies go", () => {
    const m = combinedReminderMessage(base);
    expect(m.subject).toBe("Payment reminder: 2 invoices from Sample Studio");
    for (const part of ["Hi Sample Retail,", "INV-2026-0001: ₹10,000.00, due 1 Jan 2026 (12 days ago)", "INV-2026-0002: ₹5,000.00, still open", "https://app.example.com/share/aaa", "https://app.example.com/share/bbb", "Total still to be paid: ₹15,000.00", "billing@samplestudio.example"]) expect(m.text).toContain(part);
    expect(m.html).toContain("₹15,000.00");
    expect(m.html.match(/QuoteCraft/g)?.length).toBe(1);
  });
  it("is friendlier when nothing is late, escapes what users typed and keeps the subject on one line", () => {
    expect(combinedReminderMessage({ ...base, items: base.items.map((i) => ({ ...i, daysOverdue: 0 })) }).subject).toMatch(/^Friendly reminder:/);
    const m = combinedReminderMessage({ ...base, businessName: "Evil <script>x</script>\r\nBcc: a@b.c", clientName: "<img src=x onerror=1>", items: [{ ...base.items[0], label: "<b>INV</b>" }, base.items[1]] });
    expect(m.html).not.toContain("<script>");
    expect(m.html).not.toContain("<img src=x");
    expect(m.html).not.toContain("<b>INV</b>");
    expect(m.subject).not.toMatch(/[\r\n<>]/);
  });
});

describe("one combined reminder per client (real migrations, in-memory Postgres, stubbed Resend)", () => {
  let n = 0;
  let wi = 0;
  async function fresh() {
    wi += 1;
    sessionUser = `cb${wi}`;
    await db.insert(schema.user).values({ id: sessionUser, name: "U", email: `${sessionUser}@example.com`, emailVerified: true });
    const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: sessionUser }).returning();
    await db.insert(schema.businessProfiles).values({ workspaceId: w.id, businessName: "Studio Zero" });
    sessionWorkspace = w.id;
    return w.id;
  }
  async function client(w: string, email: string | null = "client@example.com") {
    n += 1;
    const [c] = await db.insert(schema.clients).values({ workspaceId: w, name: `Client ${n}`, email }).returning();
    return c.id;
  }
  /** A Sent invoice of `unit` rupees (no tax) for a saved client. */
  async function invoice(w: string, clientId: string, unit = "10000", currency = "INR") {
    n += 1;
    const p = prepareDocument({ type: "invoice", issueDate: "2020-01-01", dueDate: "2020-01-15", clientId, clientName: `Client ${n}`, title: "Site", notes: "", form: mkForm(unit, currency) } as never);
    if (!p.ok) throw new Error("prepare");
    const r = await createDocument(db, w, sessionUser, p.doc);
    if (!r.ok) throw new Error("create");
    await setDocumentStatus(db, w, r.id, "sent");
    return r.id;
  }
  const bodies = () => fetchMock.mock.calls.map((c) => JSON.parse((c[1] as { body: string }).body));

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

  it("sends ONE email listing all of a client's invoices with the total added up by the server, and logs each invoice", async () => {
    const w = await fresh();
    const c = await client(w, "pay@client.example");
    const a = await invoice(w, c, "10000");
    const b = await invoice(w, c, "5000");
    const res = await sendCombinedReminder(db, w, [a, b], { to: "pay@client.example", ...input });
    expect(res).toMatchObject({ ok: true, sent: [a, b], skipped: [] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const sent = bodies()[0];
    expect(sent.to).toEqual(["pay@client.example"]);
    expect(sent.subject).toBe("Payment reminder: 2 invoices from Studio Zero");
    expect(sent.text).toContain("₹10,000.00");
    expect(sent.text).toContain("₹5,000.00");
    expect(sent.text).toContain("Total still to be paid: ₹15,000.00");
    expect((sent.text.match(/https:\/\/app\.example\.com\/share\//g) ?? []).length).toBe(2);
    for (const id of [a, b]) expect((await listReminders(db, w, id))[0].status).toBe("sent");
    // each invoice now shows a last reminder in the unpaid list
    const report = await unpaidInvoices(db, w, "2026-12-28");
    expect(report.currencies[0].rows.every((r) => r.lastReminderAt !== null)).toBe(true);
  });

  it("counts as ONE email toward the daily cap, while every other email still counts as one", async () => {
    const w = await fresh();
    const c = await client(w);
    const ids = [await invoice(w, c), await invoice(w, c), await invoice(w, c)];
    await sendCombinedReminder(db, w, ids, { to: "client@example.com", ...input });
    expect(await emailsSentToday(db, w)).toBe(1);
    await db.insert(schema.documentEmails).values([1, 2].map(() => ({ workspaceId: w, documentId: ids[0], toEmail: "x@example.com", status: "sent" as const })));
    expect(await emailsSentToday(db, w)).toBe(3);
  });

  it("leaves out invoices that are paid, in cooldown, link off, or another client or currency, and says why", async () => {
    const w = await fresh();
    const c = await client(w);
    const other = await client(w, "other@example.com");
    const good1 = await invoice(w, c, "10000");
    const good2 = await invoice(w, c, "2000");
    const paid = await invoice(w, c, "1000");
    await recordPayment(db, w, sessionUser, { documentId: paid, amountMinor: 100000n, paidOn: "2026-12-28", method: "upi", note: "" });
    const recent = await invoice(w, c, "3000");
    await sendCombinedReminder(db, w, [recent, good1], { to: "client@example.com", ...input }); // reminds `recent` (and good1, so use fresh ones below)
    const off = await invoice(w, c, "4000");
    await sendCombinedReminder(db, w, [off], { to: "client@example.com", ...input }); // makes its link
    await setShareActive(db, off, false);
    const diffClient = await invoice(w, other, "500");
    const usd = await invoice(w, c, "100", "USD");
    fetchMock.mockClear();
    const fresh1 = await invoice(w, c, "7000");
    const res = await sendCombinedReminder(db, w, [fresh1, good2, paid, recent, off, diffClient, usd], { to: "client@example.com", ...input });
    if (!res.ok) throw new Error("expected ok");
    expect(res.sent.sort()).toEqual([fresh1, good2].sort());
    expect(res.skipped.map((s) => s.invoiceId).sort()).toEqual([paid, recent, off, diffClient, usd].sort());
    const text = bodies()[0].text as string;
    expect(text).toContain("Total still to be paid: ₹9,000.00"); // 7,000 + 2,000 only
    expect(text).not.toContain("₹1,000.00");
    expect(text).not.toContain("₹500.00");
  });

  it("refuses when nothing is eligible, or the daily cap is used up, without sending", async () => {
    const w = await fresh();
    const c = await client(w);
    const a = await invoice(w, c);
    const b = await invoice(w, c);
    await db.insert(schema.documentEmails).values(Array.from({ length: DAILY_EMAIL_CAP }, () => ({ workspaceId: w, documentId: a, toEmail: "x@example.com", status: "sent" as const })));
    const capped = await sendCombinedReminder(db, w, [a, b], { to: "client@example.com", ...input });
    expect(capped).toMatchObject({ ok: false, reason: "daily_limit" });
    const w2 = await fresh();
    const none = await sendCombinedReminder(db, w2, [a], { to: "client@example.com", ...input }); // someone else's invoice
    expect(none).toMatchObject({ ok: false, reason: "nothing_to_send" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a failed send is logged as failed for each invoice, with plain words, and is never shown as sent", async () => {
    const w = await fresh();
    const c = await client(w);
    const ids = [await invoice(w, c), await invoice(w, c)];
    fetchMock.mockResolvedValue(new Response('{"message":"secret provider detail"}', { status: 500 }));
    const res = await sendCombinedReminder(db, w, ids, { to: "client@example.com", ...input });
    expect(res.ok).toBe(false);
    expect(JSON.stringify(res)).not.toContain("secret provider detail");
    const rows = await db.select().from(schema.documentEmails).where(eq(schema.documentEmails.workspaceId, w));
    expect(rows.map((r) => r.status)).toEqual(["failed", "failed"]);
    expect(await emailsSentToday(db, w)).toBe(0);
  });

  describe("in a batch", () => {
    it("with Combine on: one email per client and currency; a single-invoice client and a client-less invoice go the normal way", async () => {
      const w = await fresh();
      const c1 = await client(w, "one@client.example");
      const c2 = await client(w, "two@client.example");
      const a1 = await invoice(w, c1, "10000");
      const a2 = await invoice(w, c1, "5000");
      const a3 = await invoice(w, c1, "100", "USD");
      const b1 = await invoice(w, c2, "7000");
      const res = await sendBulkReminders(db, w, sessionUser, [a1, b1, a2, a3], { ...input, combine: true });
      expect(res.sent).toBe(4);
      expect(res.emails).toBe(3); // c1/INR (2 invoices), c2 (1), c1/USD (1)
      const to = bodies().map((b) => b.to[0]);
      expect(to.filter((x) => x === "one@client.example")).toHaveLength(2);
      expect(to.filter((x) => x === "two@client.example")).toHaveLength(1);
      const combined = bodies().find((b) => b.subject.includes("2 invoices"));
      expect(combined.text).toContain("Total still to be paid: ₹15,000.00");
      expect(res.outcomes.map((o) => o.status)).toEqual(["sent", "sent", "sent", "sent"]);
      expect(await emailsSentToday(db, w)).toBe(3);
    });

    it("with Combine off (the default) it is still one email per invoice", async () => {
      const w = await fresh();
      const c = await client(w);
      const ids = [await invoice(w, c), await invoice(w, c)];
      const res = await sendBulkReminders(db, w, sessionUser, ids, input);
      expect(res.emails).toBe(2);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("an invoice that cannot go in the combined email is reported as not sent, and the rest are sent", async () => {
      const w = await fresh();
      const c = await client(w);
      const ok1 = await invoice(w, c, "10000");
      const paid = await invoice(w, c, "1000");
      await recordPayment(db, w, sessionUser, { documentId: paid, amountMinor: 100000n, paidOn: "2026-12-28", method: "upi", note: "" });
      const ok2 = await invoice(w, c, "2000");
      const res = await sendBulkReminders(db, w, sessionUser, [ok1, paid, ok2], { ...input, combine: true });
      expect(res.outcomes.map((o) => o.status)).toEqual(["sent", "skipped", "sent"]);
      expect(res.emails).toBe(1);
    });

    it("stops at the daily cap (the cap counts emails, not invoices)", async () => {
      const w = await fresh();
      const c1 = await client(w, "a@client.example");
      const c2 = await client(w, "b@client.example");
      const ids = [await invoice(w, c1), await invoice(w, c1), await invoice(w, c2)];
      await db.insert(schema.documentEmails).values(Array.from({ length: DAILY_EMAIL_CAP - 1 }, () => ({ workspaceId: w, documentId: ids[0], toEmail: "x@example.com", status: "sent" as const })));
      const res = await sendBulkReminders(db, w, sessionUser, ids, { ...input, combine: true });
      expect(res.emails).toBe(1);
      expect(res.outcomes.map((o) => o.status)).toEqual(["sent", "sent", "not_attempted"]);
      expect(res.stoppedBecause).toContain("limit");
    });

    it("the route accepts combine, defaults it to off, and sends nothing for another workspace's invoices", async () => {
      const w = await fresh();
      const c = await client(w);
      const ids = [await invoice(w, c), await invoice(w, c)];
      const res = await POST(post({ invoiceIds: ids, replyTo: "me@studio.example", confirm: true, combine: true }));
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ sent: 2, emails: 1 });
      const w2 = await fresh();
      const r2 = await POST(post({ invoiceIds: ids, replyTo: "me@studio.example", confirm: true, combine: true }));
      expect((await r2.json()).sent).toBe(0);
      expect(w2).not.toBe(w);
      const bad = await POST(post({ invoiceIds: ids, replyTo: "me@studio.example", confirm: true, combine: "yes" }));
      expect(bad.status).toBe(422);
    });
  });

  it("the screen offers Combine only when two chosen invoices share a client, and still lists who is emailed", () => {
    const items = [
      { id: "1", number: "INV-1", clientName: "Laksh", email: "laksh@client.example", clientId: "c1", currency: "INR", blocked: null, balance: "₹10.00", overdue: true, daysOverdue: 2 },
      { id: "2", number: "INV-2", clientName: "Laksh", email: "laksh@client.example", clientId: "c1", currency: "INR", blocked: null, balance: "₹20.00", overdue: true, daysOverdue: 5 },
    ];
    const html = renderToStaticMarkup(createElement(BulkReminderForm, { items, configured: true, sandbox: false, defaultReplyTo: "me@studio.example", left: 24, max: 10, preview: { step: "review", picked: ["1", "2"] } }));
    expect(html).toContain("Combine each client");
    expect(html).toContain("You are about to send 2 emails for 2 invoices");
    const single = renderToStaticMarkup(createElement(BulkReminderForm, { items, configured: true, sandbox: false, defaultReplyTo: "", left: 24, max: 10, preview: { step: "review", picked: ["1"] } }));
    expect(single).not.toContain("Combine each client");
  });
});
