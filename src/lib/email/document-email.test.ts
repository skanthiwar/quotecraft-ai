import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import { exportAccountData } from "@/lib/account/export";
import { createDocument, setDocumentStatus } from "@/lib/documents/repo";
import { prepareDocument } from "@/lib/documents/prepare";
import { setShareActive } from "./test-helpers";

let db: AppDb;
let sessionWorkspace: string | null = null;
let sessionUser = "em0";
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("@/lib/auth/session", () => ({
  getSessionFromRequest: async () => (sessionWorkspace ? { user: { id: sessionUser, name: "U", email: "u@example.com" }, workspaceId: sessionWorkspace, role: "owner" } : null),
  unauthorized: () => Response.json({ error: "Your session has ended. Please sign in again." }, { status: 401 }),
}));

import { POST } from "@/app/api/documents/[id]/email/route";
import { documentEmailMessage, documentEmailSubject, oneLine } from "./document-email";
import { DAILY_EMAIL_CAP, emailsSentToday, listDocumentEmails } from "./document-mail-service";
import { addressOf, isSandboxSender, sendDocumentMail } from "./send-document";

// Only calls to Resend are intercepted. The PDF engine loads a WebAssembly file through fetch and must keep working.
const realFetch = globalThis.fetch;
const stubResend = (mock: (url: string, init: RequestInit & { headers: Record<string, string>; body: string }) => Promise<Response>) =>
  vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) => (String(url).startsWith("https://api.resend.com") ? mock(String(url), init as never) : realFetch(url as never, init)));

const baseInput = { businessName: "Sample Studio", docLabel: "Invoice", number: "INV-2026-0042", clientName: "Sample Retail", facts: [{ label: "Invoice total", value: "₹23,600.00" }, { label: "Due date", value: "31 Dec 2099" }], message: "", url: "https://app.example.com/share/abc", replyTo: "billing@samplestudio.example", hasPdf: true };

describe("the email a business sends to its client", () => {
  it("names the business, the document, the amount, the link and where replies go", () => {
    const m = documentEmailMessage(baseInput);
    expect(m.subject).toBe("Invoice INV-2026-0042 from Sample Studio");
    for (const part of ["Hi Sample Retail,", "Sample Studio has sent you an invoice (INV-2026-0042).", "Invoice total: ₹23,600.00", "https://app.example.com/share/abc", "billing@samplestudio.example"]) expect(m.text).toContain(part);
    expect(m.html).toContain("View Invoice INV-2026-0042");
    expect(m.html).toContain("PDF is attached");
    expect(documentEmailMessage({ ...baseInput, docLabel: "Quotation", number: null }).text).toContain("has sent you a quotation.");
  });
  it("escapes everything a user typed, and keeps the subject on one line", () => {
    const m = documentEmailMessage({ ...baseInput, businessName: 'Evil <script>alert(1)</script>\r\nBcc: x@y.com', clientName: "<img src=x onerror=1>", message: '<b>hi</b>\r\nBcc: spy@example.com' });
    expect(m.html).not.toContain("<script>");
    expect(m.html).not.toContain("<img src=x");
    expect(m.html).not.toContain("<b>hi</b>");
    expect(m.html).toContain("&lt;b&gt;hi&lt;/b&gt;");
    expect(m.subject).not.toMatch(/[\r\n<>]/);
    expect(documentEmailSubject({ ...baseInput, businessName: "A\r\nSubject: spoof" })).not.toMatch(/[\r\n]/);
    expect(oneLine("a\n\nb\t c")).toBe("a b c");
  });
  it("does not put QuoteCraft's brand on the business's email, apart from one small line", () => {
    const m = documentEmailMessage(baseInput);
    expect(m.html.match(/QuoteCraft/g)?.length).toBe(1); // only the small footer line
    expect(m.html).toContain("Sent with QuoteCraft AI on behalf of Sample Studio");
  });
});

describe("sender address helpers", () => {
  it("reads the bare address and spots Resend's test sender", () => {
    expect(addressOf("QuoteCraft <hi@mail.example.com>")).toBe("hi@mail.example.com");
    expect(addressOf("hi@mail.example.com")).toBe("hi@mail.example.com");
    expect(isSandboxSender("onboarding@resend.dev")).toBe(true);
    expect(isSandboxSender("Q <x@RESEND.DEV>")).toBe(true);
    expect(isSandboxSender("hi@mail.example.com")).toBe(false);
    expect(isSandboxSender(undefined)).toBe(false);
  });
});

const mailInput = { to: "client@example.com", replyTo: "billing@samplestudio.example", fromName: "Sample Studio", subject: "Invoice", text: "t", html: "<p>h</p>", attachment: { filename: "invoice.pdf", content: Buffer.from("%PDF-1.7 test") } };

describe("sending through Resend (stubbed, nothing leaves this machine)", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    process.env.RESEND_API_KEY = "re_test_key_123";
    process.env.EMAIL_FROM = "QuoteCraft <noreply@mail.example.com>";
    fetchMock.mockReset();
    stubResend(fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("sends the business's name as the sender, a reply-to, and the PDF as base64", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    expect(await sendDocumentMail(mailInput)).toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.headers.Authorization).toBe("Bearer re_test_key_123");
    const body = JSON.parse(init.body);
    expect(body.from).toBe("Sample Studio <noreply@mail.example.com>");
    expect(body.to).toEqual(["client@example.com"]);
    expect(body.reply_to).toBe("billing@samplestudio.example");
    expect(body.attachments).toEqual([{ filename: "invoice.pdf", content: Buffer.from("%PDF-1.7 test").toString("base64") }]);
  });
  it("cannot be talked into a second recipient or a spoofed sender name", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    await sendDocumentMail({ ...mailInput, fromName: 'Evil" <evil@x.com>\r\nBcc: y@z.com' });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.from).not.toMatch(/[\r\n"]/);
    expect(body.from.endsWith("<noreply@mail.example.com>")).toBe(true);
    expect(body.to).toHaveLength(1);
  });
  it("refuses to run without a key or sender, without calling out", async () => {
    delete process.env.RESEND_API_KEY;
    expect(await sendDocumentMail(mailInput)).toMatchObject({ ok: false, reason: "not_configured" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("turns Resend's errors into plain reasons", async () => {
    const cases: [number, string, string][] = [
      [403, '{"message":"You can only send testing emails to your own email address (me@x.com)."}', "sandbox_recipient"],
      [403, '{"message":"The mail.example.com domain is not verified. Please, add and verify your domain."}', "domain_unverified"],
      [429, '{"name":"rate_limit_exceeded"}', "rate_limited"],
      [422, '{"message":"Invalid `to` field."}', "rejected"],
      [500, "oops", "rejected"],
    ];
    for (const [status, text, reason] of cases) {
      fetchMock.mockResolvedValueOnce(new Response(text, { status }));
      expect(await sendDocumentMail(mailInput)).toMatchObject({ ok: false, reason });
    }
    fetchMock.mockRejectedValueOnce(new Error("socket hang up"));
    expect(await sendDocumentMail(mailInput)).toMatchObject({ ok: false, reason: "rejected" });
  });
});

const form = { currency: "INR", lines: [{ id: "a", description: "Design work", quantity: "2", unitPrice: "10000" }], discountKind: "none", discountValue: "", taxKind: "gst_intra", gstRatePercent: "18" };
const invoice = { type: "invoice", issueDate: "2026-12-01", dueDate: "2099-12-31", clientName: "Sample Retail", title: "Site", notes: "", form };
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (body: unknown, origin = "https://app.example.com") => new Request(`${origin}/api/documents/x/email`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const good = { to: "Client@Example.com", replyTo: "billing@samplestudio.example", message: "Thanks!" };

describe("POST /api/documents/[id]/email (real migrations, in-memory Postgres, stubbed Resend)", () => {
  const ws: string[] = [];
  const fetchMock = vi.fn();

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    for (let i = 0; i < 3; i++) {
      await db.insert(schema.user).values({ id: `em${i}`, name: "U", email: `em${i}@example.com`, emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: `em${i}` }).returning();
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
    sessionWorkspace = ws[0];
    sessionUser = "em0";
  });
  afterEach(() => vi.unstubAllGlobals());

  async function make(status?: "sent" | "paid" | "void", w = 0, input: unknown = invoice) {
    const p = prepareDocument(input);
    if (!p.ok) throw new Error(`bad: ${p.error}`);
    const r = await createDocument(db, ws[w], `em${w}`, p.doc);
    if (!r.ok) throw new Error("create failed");
    if (status) await setDocumentStatus(db, ws[w], r.id, status);
    return r.id;
  }

  it("needs a signed-in user, and only reaches the user's own documents", async () => {
    const id = await make("sent");
    sessionWorkspace = null;
    expect((await POST(post(good), ctx(id))).status).toBe(401);
    sessionWorkspace = ws[1];
    sessionUser = "em1";
    expect((await POST(post(good), ctx(id))).status).toBe(404);
    expect((await POST(post(good), ctx("not-a-uuid"))).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("emails the link and the PDF, records it, and uses the address the owner is on for the link", async () => {
    const id = await make("sent");
    const res = await POST(post(good, "https://quotecraft.example.org"), ctx(id));
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.to).toEqual(["client@example.com"]); // lower-cased
    expect(body.reply_to).toBe("billing@samplestudio.example");
    expect(body.from).toBe("Studio 0 <noreply@mail.example.com>");
    expect(body.subject).toMatch(/^Invoice INV-\d{4}-\d{4} from Studio 0$/);
    expect(body.text).toMatch(/https:\/\/quotecraft\.example\.org\/share\/[A-Za-z0-9_-]{43}/);
    expect(body.text).toContain("Thanks!");
    expect(body.text).toContain("Invoice total: ₹23,600.00");
    expect(Buffer.from(body.attachments[0].content, "base64").subarray(0, 5).toString()).toBe("%PDF-");
    const log = await listDocumentEmails(db, ws[0], id);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ toEmail: "client@example.com", status: "sent" });
    // the link was made for the owner on the way
    const [link] = await db.select().from(schema.shareLinks);
    expect(link.active).toBe(true);
  });

  it("will not email a draft, a cancelled invoice, or a proposal with nothing written, and will not switch a turned-off link back on", async () => {
    expect(await (await POST(post(good), ctx(await make()))).json()).toMatchObject({ reason: "draft" });
    expect(await (await POST(post(good), ctx(await make("void")))).json()).toMatchObject({ reason: "void" });
    const prop = await createDocument(db, ws[0], "em0", { type: "proposal", title: "P", clientName: "C", clientId: null, currency: null, totalMinor: null, content: { clientName: "C", title: "P", sections: [] } });
    if (!prop.ok) throw new Error("proposal");
    await setDocumentStatus(db, ws[0], prop.id, "sent");
    expect(await (await POST(post(good), ctx(prop.id))).json()).toMatchObject({ reason: "unavailable" }); // a proposal can be emailed, but this one has no content
    const off = await make("sent");
    expect((await POST(post(good), ctx(off))).status).toBe(200);
    await setShareActive(db, off, false);
    const r = await POST(post(good), ctx(off));
    expect(r.status).toBe(422);
    expect((await r.json()).reason).toBe("link_off");
    expect(fetchMock).toHaveBeenCalledTimes(1); // only the first, successful one
  });

  it("rejects a bad address or an over-long note before anything is sent", async () => {
    const id = await make("sent");
    for (const bad of [{ ...good, to: "not an email" }, { ...good, to: "a@b.com\r\nBcc: x@y.com" }, { ...good, to: "a@b.com, c@d.com" }, { ...good, replyTo: "nope" }, { ...good, message: "x".repeat(601) }, {}]) {
      expect((await POST(post(bad), ctx(id))).status).toBe(422);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says so plainly when email is not switched on, and when Resend refuses", async () => {
    const id = await make("sent");
    delete process.env.RESEND_API_KEY;
    const off = await POST(post(good), ctx(id));
    expect(off.status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
    process.env.RESEND_API_KEY = "re_test_key_123";
    fetchMock.mockResolvedValue(new Response('{"message":"You can only send testing emails to your own email address (me@x.com)."}', { status: 403 }));
    const refused = await POST(post(good), ctx(id));
    expect(refused.status).toBe(422);
    const data = await refused.json();
    expect(data.reason).toBe("sandbox_recipient");
    expect(data.error).not.toContain("me@x.com"); // the provider's own words stay in the logs
    const log = await listDocumentEmails(db, ws[0], id);
    expect(log[0]).toMatchObject({ status: "failed" });
    expect(log[0].toEmail).toBe("client@example.com");
  });

  it("stops at the daily cap and the hourly limit", async () => {
    sessionWorkspace = ws[2];
    sessionUser = "em2";
    const id = await make("sent", 2);
    for (let i = 0; i < DAILY_EMAIL_CAP; i++) await db.insert(schema.documentEmails).values({ workspaceId: ws[2], documentId: id, toEmail: "x@example.com", status: "sent" });
    expect(await emailsSentToday(db, ws[2])).toBe(DAILY_EMAIL_CAP);
    const capped = await POST(post(good), ctx(id));
    expect(capped.status).toBe(429);
    expect((await capped.json()).reason).toBe("daily_limit");
    expect(fetchMock).not.toHaveBeenCalled();
    // failed sends do not count against the daily cap, but the hourly limit counts every attempt
    await db.delete(schema.documentEmails);
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) codes.push((await POST(post(good), ctx(id))).status);
    expect(codes.filter((c) => c === 200).length).toBeLessThanOrEqual(10);
    expect(codes[10]).toBe(429);
  });

  it("is part of the account export", async () => {
    const id = await make("sent");
    await db.insert(schema.documentEmails).values({ workspaceId: ws[0], documentId: id, toEmail: "kept@example.com", status: "sent" });
    const data = await exportAccountData(db, ws[0], "em0");
    expect(data.documentEmails.length).toBeGreaterThan(0);
    expect(Object.keys(data.documentEmails[0]).sort()).toEqual(["documentId", "sentAt", "status", "toEmail"]);
  });
});
