import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import { createDocument, setDocumentStatus } from "@/lib/documents/repo";
import { prepareDocument } from "@/lib/documents/prepare";
import { recordPayment } from "@/lib/payments/repo";
import { setShareActive } from "./test-helpers";

let db: AppDb;
let sessionWorkspace: string | null = null;
let sessionUser = "rm0";
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("@/lib/auth/session", () => ({
  getSessionFromRequest: async () => (sessionWorkspace ? { user: { id: sessionUser, name: "U", email: "u@example.com" }, workspaceId: sessionWorkspace, role: "owner" } : null),
  unauthorized: () => Response.json({ error: "Your session has ended. Please sign in again." }, { status: 401 }),
}));

import { POST } from "@/app/api/documents/[id]/reminder/route";
import { listDocumentEmails } from "./document-mail-service";
import { reminderEmailMessage, reminderSubject } from "./reminder-email";
import { listReminders, nextReminderAllowedAt, REMINDER_COOLDOWN_DAYS } from "./reminder-service";

const realFetch = globalThis.fetch;
const stubResend = (mock: (url: string, init: RequestInit & { headers: Record<string, string>; body: string }) => Promise<Response>) =>
  vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) => (String(url).startsWith("https://api.resend.com") ? mock(String(url), init as never) : realFetch(url as never, init)));

const base = { businessName: "Sample Studio", docLabel: "Invoice", number: "INV-2026-0042", clientName: "Sample Retail", balance: "₹13,600.00", dueLabel: "1 Jan 2026", daysOverdue: 12, message: "", url: "https://app.example.com/share/abc", replyTo: "billing@samplestudio.example" };

describe("the payment reminder email", () => {
  it("says what is owed, since when, and where replies go, and tells people who already paid to ignore it", () => {
    const m = reminderEmailMessage(base);
    expect(m.subject).toBe("Payment reminder: Invoice INV-2026-0042 from Sample Studio");
    for (const part of ["Hi Sample Retail,", "was due on 1 Jan 2026 (12 days ago)", "₹13,600.00", "https://app.example.com/share/abc", "billing@samplestudio.example", "If you have already paid"]) expect(m.text).toContain(part);
    expect(m.html).toContain("View Invoice INV-2026-0042");
  });
  it("the stage changes the wording only for late invoices; no stage keeps the usual wording", () => {
    expect(reminderEmailMessage({ ...base, stage: 2 }).subject).toMatch(/^Second reminder:/);
    expect(reminderEmailMessage({ ...base, stage: 3 }).subject).toMatch(/^Final reminder:/);
    expect(reminderEmailMessage({ ...base, stage: 3 }).html).toContain("final reminder");
    expect(reminderEmailMessage({ ...base, stage: 1 })).toEqual(reminderEmailMessage(base));
    expect(reminderEmailMessage({ ...base, daysOverdue: 0, dueLabel: "31 Dec 2099", stage: 3 }).subject).toMatch(/^Friendly reminder:/);
  });

  it("is gentler before the due date, and copes with no due date", () => {
    const soon = reminderEmailMessage({ ...base, daysOverdue: 0, dueLabel: "31 Dec 2099" });
    expect(soon.subject).toMatch(/^Friendly reminder:/);
    expect(soon.text).toContain("is due on 31 Dec 2099");
    expect(reminderEmailMessage({ ...base, daysOverdue: 0, dueLabel: null }).text).toContain("is still open");
    expect(reminderEmailMessage({ ...base, daysOverdue: 1 }).text).toContain("(1 day ago)");
  });
  it("escapes what a user typed, keeps the subject on one line, and carries only one small QuoteCraft mention", () => {
    const m = reminderEmailMessage({ ...base, businessName: "Evil <script>alert(1)</script>\r\nBcc: x@y.com", clientName: "<img src=x onerror=1>", message: "<b>hi</b>\r\nBcc: spy@example.com" });
    expect(m.html).not.toContain("<script>");
    expect(m.html).not.toContain("<img src=x");
    expect(m.html).toContain("&lt;b&gt;hi&lt;/b&gt;");
    expect(m.subject).not.toMatch(/[\r\n<>]/);
    expect(reminderSubject({ ...base, businessName: "A\r\nSubject: spoof" })).not.toMatch(/[\r\n]/);
    expect(reminderEmailMessage(base).html.match(/QuoteCraft/g)?.length).toBe(1);
  });
});

const form = { currency: "INR", lines: [{ id: "a", description: "Design work", quantity: "2", unitPrice: "10000" }], discountKind: "none", discountValue: "", taxKind: "gst_intra", gstRatePercent: "18" };
const invoice = { type: "invoice", issueDate: "2020-01-01", dueDate: "2020-01-15", clientName: "Sample Retail", title: "Site", notes: "", form };
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (body: unknown) => new Request("https://app.example.com/api/documents/x/reminder", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const good = { to: "Client@Example.com", replyTo: "billing@samplestudio.example", message: "Gentle nudge!" };

describe("POST /api/documents/[id]/reminder (real migrations, in-memory Postgres, stubbed Resend)", () => {
  const ws: string[] = [];
  const fetchMock = vi.fn();
  const N = 8;

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    for (let i = 0; i < N; i++) {
      await db.insert(schema.user).values({ id: `rm${i}`, name: "U", email: `rm${i}@example.com`, emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: `rm${i}` }).returning();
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

  // Each test uses its own user and workspace, so the hourly and daily limits of one never touch another.
  const as = (w: number) => {
    sessionWorkspace = ws[w];
    sessionUser = `rm${w}`;
  };
  async function make(w: number, status?: "sent" | "paid" | "void", input: unknown = invoice) {
    const p = prepareDocument(input);
    if (!p.ok) throw new Error(`bad: ${p.error}`);
    const r = await createDocument(db, ws[w], `rm${w}`, p.doc);
    if (!r.ok) throw new Error("create failed");
    if (status) await setDocumentStatus(db, ws[w], r.id, status);
    return r.id;
  }
  const reasonOf = async (res: Response) => (await res.json()).reason;

  it("needs a signed-in user, and only reaches the user's own invoices", async () => {
    as(0);
    const id = await make(0, "sent");
    sessionWorkspace = null;
    expect((await POST(post(good), ctx(id))).status).toBe(401);
    as(1);
    expect((await POST(post(good), ctx(id))).status).toBe(404);
    expect((await POST(post(good), ctx("not-a-uuid"))).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the reminder with the real balance and days late, no attachment, and records it as a reminder", async () => {
    as(2);
    const id = await make(2, "sent");
    const paid = await recordPayment(db, ws[2], "rm2", { documentId: id, amountMinor: 1_000_000n, paidOn: "2020-01-10", method: "upi", note: "" });
    expect(paid.ok).toBe(true);
    const res = await POST(post(good), ctx(id));
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.to).toEqual(["client@example.com"]);
    expect(body.reply_to).toBe("billing@samplestudio.example");
    expect(body.from).toBe("Studio 2 <noreply@mail.example.com>");
    expect(body.subject).toMatch(/^Payment reminder: Invoice INV-\d{4}-\d{4} from Studio 2$/);
    expect(body.text).toContain("₹13,600.00"); // 23,600 less the 10,000 already received, worked out on the server
    expect(body.text).toContain("was due on");
    expect(body.text).toContain("Gentle nudge!");
    expect(body.text).toMatch(/https:\/\/app\.example\.com\/share\/[A-Za-z0-9_-]{43}/);
    expect(body.attachments).toBeUndefined();
    const reminders = await listReminders(db, ws[2], id);
    expect(reminders).toHaveLength(1);
    expect(reminders[0]).toMatchObject({ toEmail: "client@example.com", status: "sent" });
    expect(await listDocumentEmails(db, ws[2], id)).toHaveLength(0); // reminders do not show as "the document was emailed"
    const [audit] = await db.select().from(schema.auditLog).where(eq(schema.auditLog.workspaceId, ws[2]));
    expect(audit.action).toBe("email.reminder");
  });

  it("allows one reminder per invoice every few days, and a failed send does not start the wait", async () => {
    as(3);
    const id = await make(3, "sent");
    fetchMock.mockResolvedValueOnce(new Response('{"name":"rate_limit_exceeded"}', { status: 429 }));
    const failed = await POST(post(good), ctx(id));
    expect(failed.status).toBe(503);
    expect(await nextReminderAllowedAt(db, ws[3], id)).toBeNull();
    expect((await listReminders(db, ws[3], id))[0].status).toBe("failed");

    expect((await POST(post(good), ctx(id))).status).toBe(200);
    const again = await POST(post(good), ctx(id));
    expect(again.status).toBe(429);
    expect(await reasonOf(again)).toBe("too_soon");
    expect(fetchMock).toHaveBeenCalledTimes(2); // the failed one and the good one, never a third
    const next = await nextReminderAllowedAt(db, ws[3], id);
    expect(next).not.toBeNull();
    expect(next!.getTime() - Date.now()).toBeGreaterThan((REMINDER_COOLDOWN_DAYS - 0.1) * 86_400_000);
    // Another invoice of the same client is not held up by this one.
    expect((await POST(post(good), ctx(await make(3, "sent")))).status).toBe(200);
  });

  it("will not chase a draft, a cancelled or settled invoice, a quotation, or through a link the owner turned off", async () => {
    as(4);
    expect(await reasonOf(await POST(post(good), ctx(await make(4))))).toBe("not_open");
    expect(await reasonOf(await POST(post(good), ctx(await make(4, "void"))))).toBe("not_open");
    expect(await reasonOf(await POST(post(good), ctx(await make(4, "paid"))))).toBe("paid");
    const q = await make(4, "sent", { type: "quotation", clientName: "Sample Retail", title: "Q", notes: "", form });
    expect(await reasonOf(await POST(post(good), ctx(q)))).toBe("not_invoice");
    // Fully paid by payments (status flips to Paid on its own).
    const settled = await make(4, "sent");
    await recordPayment(db, ws[4], "rm4", { documentId: settled, amountMinor: 2_360_000n, paidOn: "2020-01-10", method: "upi", note: "" });
    expect(await reasonOf(await POST(post(good), ctx(settled)))).toBe("paid");
    // Link turned off.
    const off = await make(4, "sent");
    expect((await POST(post(good), ctx(off))).status).toBe(200);
    await setShareActive(db, off, false);
    await db.delete(schema.documentEmails).where(eq(schema.documentEmails.documentId, off)); // clear the wait so the link is what stops it
    expect(await reasonOf(await POST(post(good), ctx(off)))).toBe("link_off");
    expect(fetchMock).toHaveBeenCalledTimes(1); // only the one allowed send above reached the email service
  });

  it("stops at the daily email cap, which reminders share with document emails", async () => {
    as(5);
    const id = await make(5, "sent");
    const other = await make(5, "sent");
    await db.insert(schema.documentEmails).values(Array.from({ length: 25 }, () => ({ workspaceId: ws[5], documentId: other, toEmail: "a@b.com", status: "sent" as const })));
    const res = await POST(post(good), ctx(id));
    expect(res.status).toBe(429);
    expect(await reasonOf(res)).toBe("daily_limit");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("checks the email addresses, and says so plainly when email is not switched on", async () => {
    as(6);
    const id = await make(6, "sent");
    expect((await POST(post({ ...good, to: "nope" }), ctx(id))).status).toBe(422);
    expect((await POST(post({ ...good, message: "x".repeat(601) }), ctx(id))).status).toBe(422);
    delete process.env.RESEND_API_KEY;
    expect((await POST(post(good), ctx(id))).status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
