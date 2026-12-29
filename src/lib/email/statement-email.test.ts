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
import { createOrRotateStatementShare, getStatementShare, revokeStatementShare } from "@/lib/statements/share";

let db: AppDb;
let sessionWorkspace: string | null = null;
let sessionUser = "se0";
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("@/lib/auth/session", () => ({
  getSessionFromRequest: async () => (sessionWorkspace ? { user: { id: sessionUser, name: "U", email: "u@example.com" }, workspaceId: sessionWorkspace, role: "owner" } : null),
  unauthorized: () => Response.json({ error: "Your session has ended. Please sign in again." }, { status: 401 }),
}));

import { POST } from "@/app/api/clients/[id]/statement/email/route";
import { DAILY_EMAIL_CAP, emailsSentToday } from "./document-mail-service";
import { listStatementEmails } from "./statement-mail-service";

const realFetch = globalThis.fetch;
const stubResend = (mock: (url: string, init: RequestInit & { body: string }) => Promise<Response>) =>
  vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) => (String(url).startsWith("https://api.resend.com") ? mock(String(url), init as never) : realFetch(url as never, init)));

const form = { currency: "INR", lines: [{ id: "a", description: "Design work", quantity: "1", unitPrice: "10000" }], discountKind: "none", discountValue: "", taxKind: "gst_intra", gstRatePercent: "18" };
const P = { currency: "INR", from: "2026-04-01", to: "2027-03-31" };
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (body: unknown, origin = "https://app.example.com") => new Request(`${origin}/api/clients/x/statement/email`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const good = { ...P, toEmail: "Client@Example.com", replyTo: "billing@samplestudio.example", message: "Here is your statement." };

describe("emailing a client statement (real migrations, in-memory Postgres, stubbed Resend)", () => {
  const ws: string[] = [];
  const client: string[] = [];
  const fetchMock = vi.fn();
  const N = 8;

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    for (let i = 0; i < N; i++) {
      await db.insert(schema.user).values({ id: `se${i}`, name: "U", email: `se${i}@example.com`, emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: `se${i}` }).returning();
      ws.push(w.id);
      await db.insert(schema.businessProfiles).values({ workspaceId: w.id, businessName: `Studio ${i}` });
      const [c] = await db.insert(schema.clients).values({ workspaceId: w.id, name: "Sample Traders" }).returning();
      client.push(c.id);
      // 10,000 + 18% = 11,800 billed, 5,000 received: 6,800 due.
      const p = prepareDocument({ type: "invoice", clientId: c.id, issueDate: "2026-06-01", dueDate: "2026-06-15", clientName: "Sample Traders", title: "Work", notes: "", form });
      if (!p.ok) throw new Error("prepare");
      const d = await createDocument(db, w.id, `se${i}`, p.doc);
      if (!d.ok) throw new Error("create");
      await setDocumentStatus(db, w.id, d.id, "sent");
      await recordPayment(db, w.id, `se${i}`, { documentId: d.id, amountMinor: 500_000n, paidOn: "2026-06-10", method: "upi", note: "" });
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
    sessionUser = `se${w}`;
  };

  it("needs a signed-in user, and only reaches the user's own clients", async () => {
    as(0);
    sessionWorkspace = null;
    expect((await POST(post(good), ctx(client[0]))).status).toBe(401);
    as(1);
    expect((await POST(post(good), ctx(client[0]))).status).toBe(404); // client 0 belongs to workspace 0
    expect((await POST(post(good), ctx("not-a-uuid"))).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("emails the link and the PDF from the business name, with the period and the balance, and records it", async () => {
    as(2);
    const res = await POST(post(good, "https://quotecraft.example.org"), ctx(client[2]));
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.to).toEqual(["client@example.com"]); // lower-cased
    expect(body.reply_to).toBe("billing@samplestudio.example");
    expect(body.from).toBe("Studio 2 <noreply@mail.example.com>");
    expect(body.subject).toBe("Statement of account from Studio 2");
    expect(body.text).toContain("Studio 2 has sent you a statement of account.");
    expect(body.text).toContain("Here is your statement.");
    expect(body.text).toContain("Period: 1 Apr 2026 to 31 Mar 2027");
    expect(body.text).toContain("Balance due: ₹6,800.00");
    expect(body.text).toMatch(/https:\/\/quotecraft\.example\.org\/share\/statement\/[A-Za-z0-9_-]{43}/);
    expect(body.attachments[0].filename).toBe("statement-Sample-Traders-2026-04-01-to-2027-03-31.pdf");
    expect(Buffer.from(body.attachments[0].content, "base64").subarray(0, 5).toString()).toBe("%PDF-");
    expect(await listStatementEmails(db, ws[2], { clientId: client[2], ...P })).toMatchObject([{ toEmail: "client@example.com", status: "sent" }]);
    // The link was made for the owner on the way, and a different period has its own (empty) history.
    expect((await getStatementShare(db, ws[2], { clientId: client[2], ...P }))?.active).toBe(true);
    expect(await listStatementEmails(db, ws[2], { clientId: client[2], ...P, from: "2025-04-01", to: "2026-03-31" })).toHaveLength(0);
    const [audit] = await db.select().from(schema.auditLog).where(eq(schema.auditLog.workspaceId, ws[2]));
    expect(audit.action).toBe("email.send");
  });

  it("uses the link that already exists, and never switches a turned-off link back on", async () => {
    as(3);
    const made = await createOrRotateStatementShare(db, ws[3], { clientId: client[3], ...P });
    if (!made.ok) throw new Error("link");
    expect((await POST(post(good), ctx(client[3]))).status).toBe(200);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).text).toContain(made.share.token);
    await revokeStatementShare(db, ws[3], { clientId: client[3], ...P });
    const res = await POST(post(good), ctx(client[3]));
    expect(res.status).toBe(422);
    expect((await res.json()).reason).toBe("link_off");
    expect((await getStatementShare(db, ws[3], { clientId: client[3], ...P }))?.active).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("checks the input before anything is sent: addresses, a long note, the period, and a currency the client was never billed in", async () => {
    as(4);
    expect((await POST(post({ ...good, toEmail: "nope" }), ctx(client[4]))).status).toBe(422);
    expect((await POST(post({ ...good, replyTo: "nope" }), ctx(client[4]))).status).toBe(422);
    expect((await POST(post({ ...good, message: "x".repeat(601) }), ctx(client[4]))).status).toBe(422);
    expect((await POST(post({ ...good, from: "nope" }), ctx(client[4]))).status).toBe(422);
    expect((await POST(post({ ...good, from: "2027-05-01" }), ctx(client[4]))).status).toBe(422); // starts after it ends
    expect((await POST(post({ ...good, currency: "EUR" }), ctx(client[4]))).status).toBe(422);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says so plainly when email is not switched on, without calling out", async () => {
    as(5);
    delete process.env.RESEND_API_KEY;
    const res = await POST(post(good), ctx(client[5]));
    expect(res.status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("records a refusal by the email service in plain words, and does not count it toward the daily cap", async () => {
    as(6);
    fetchMock.mockResolvedValue(new Response('{"message":"The mail.example.com domain is not verified. Please, add and verify your domain."}', { status: 403 }));
    const res = await POST(post(good), ctx(client[6]));
    expect(res.status).toBe(422);
    const log = await listStatementEmails(db, ws[6], { clientId: client[6], ...P });
    expect(log).toMatchObject([{ status: "failed" }]);
    expect(JSON.stringify(await db.select().from(schema.statementEmails))).not.toContain("re_test_key");
    expect(await emailsSentToday(db, ws[6])).toBe(0);
  });

  it("shares the daily cap with every other email, and shows up in the account export", async () => {
    as(7);
    // 24 document emails already today, so one more statement is the 25th and the next is refused.
    const [doc] = await db.select({ id: schema.documents.id }).from(schema.documents).where(eq(schema.documents.workspaceId, ws[7])).limit(1);
    await db.insert(schema.documentEmails).values(Array.from({ length: DAILY_EMAIL_CAP - 1 }, () => ({ workspaceId: ws[7], documentId: doc.id, toEmail: "a@b.com", status: "sent" as const })));
    expect((await POST(post(good), ctx(client[7]))).status).toBe(200);
    expect(await emailsSentToday(db, ws[7])).toBe(DAILY_EMAIL_CAP);
    const refused = await POST(post(good), ctx(client[7]));
    expect(refused.status).toBe(429);
    expect((await refused.json()).reason).toBe("daily_limit");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const data = await exportAccountData(db, ws[7], "se7");
    expect((data as { statementEmails: unknown[] }).statementEmails).toHaveLength(1);
  });
});
