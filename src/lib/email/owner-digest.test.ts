import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import { exportAccountData } from "@/lib/account/export";
import { createDocument, setDocumentStatus } from "@/lib/documents/repo";
import { prepareDocument } from "@/lib/documents/prepare";
import { recordPayment } from "@/lib/payments/repo";
import { OwnerDigestForm } from "@/components/settings/owner-digest-form";
import { buildDigest, getDigestSetting, runDueDigests, setDigestEnabled } from "./owner-digest";
import { digestIsEmpty, digestMessage } from "./owner-digest-email";

let db: AppDb;
let sessionWorkspace: string | null = null;
let sessionUser = "dg0";
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/lib/auth/session", () => ({
  getSessionFromRequest: async () => (sessionWorkspace ? { user: { id: sessionUser, name: "U", email: `${sessionUser}@example.com` }, workspaceId: sessionWorkspace, role: "owner" } : null),
  unauthorized: () => Response.json({ error: "Your session has ended. Please sign in again." }, { status: 401 }),
}));
import { PUT } from "@/app/api/settings/digest/route";

const realFetch = globalThis.fetch;
const fetchMock = vi.fn();
const TODAY = "2026-06-10"; // a fixed India date; the digest is about 2026-06-09
const form = { currency: "INR", lines: [{ id: "a", description: "Design work", quantity: "2", unitPrice: "10000" }], discountKind: "none", discountValue: "", taxKind: "gst_intra", gstRatePercent: "18" };
const req = (body: unknown) => new Request("https://app.example.com/api/settings/digest", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("owner morning digest (real migrations, in-memory Postgres, stubbed Resend)", () => {
  let wi = 0;
  async function fresh(verified = true) {
    wi += 1;
    sessionUser = `dg${wi}`;
    await db.insert(schema.user).values({ id: sessionUser, name: "U", email: `${sessionUser}@example.com`, emailVerified: verified });
    const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: sessionUser }).returning();
    await db.insert(schema.businessProfiles).values({ workspaceId: w.id, businessName: "Studio Zero" });
    sessionWorkspace = w.id;
    return w.id;
  }
  async function invoice(w: string, dueDate: string, client = "Sample Retail", number?: string) {
    const p = prepareDocument({ type: "invoice", issueDate: "2026-01-01", dueDate, clientName: client, title: "Site", notes: "", form } as never);
    if (!p.ok) throw new Error("prepare");
    const r = await createDocument(db, w, sessionUser, p.doc);
    if (!r.ok) throw new Error("create");
    await setDocumentStatus(db, w, r.id, "sent");
    if (number) await db.update(schema.documents).set({ number }).where(eq(schema.documents.id, r.id));
    return r.id;
  }
  const bodies = () => fetchMock.mock.calls.map((c) => JSON.parse((c[1] as { body: string }).body));

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
  });
  beforeEach(async () => {
    await db.delete(schema.ownerDigests); // the daily run is global, so start clean
    process.env.RESEND_API_KEY = "re_test_key_123";
    process.env.EMAIL_FROM = "QuoteCraft <noreply@mail.example.com>";
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) => (String(url).startsWith("https://api.resend.com") ? fetchMock(String(url), init) : realFetch(url as never, init)));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is off until switched on, and turning it on needs email to be set up and sends nothing at once", async () => {
    const w = await fresh();
    expect(await getDigestSetting(db, w)).toEqual({ enabled: false, lastSentOn: null });
    delete process.env.RESEND_API_KEY;
    expect(await setDigestEnabled(db, w, sessionUser, true, "https://app.example.com")).toMatchObject({ ok: false, reason: "not_configured" });
    expect((await getDigestSetting(db, w)).enabled).toBe(false);
    process.env.RESEND_API_KEY = "re_test_key_123";
    expect(await setDigestEnabled(db, w, sessionUser, true, "https://app.example.com")).toEqual({ ok: true });
    expect((await getDigestSetting(db, w)).enabled).toBe(true);
    expect(await setDigestEnabled(db, w, sessionUser, false, "https://app.example.com")).toEqual({ ok: true });
    expect((await db.select().from(schema.ownerDigests).where(eq(schema.ownerDigests.workspaceId, w)))).toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("works out overdue, newly overdue, due soon, payments, emails, answers and failed sends from saved records", async () => {
    const w = await fresh();
    const late = await invoice(w, "2026-05-31", "Late Co", "INV-A"); // 10 days overdue
    const yest = await invoice(w, "2026-06-09", "Yesterday Co", "INV-B"); // became overdue yesterday
    await invoice(w, "2026-06-12", "Soon Co", "INV-C"); // due in 2 days
    await invoice(w, "2026-08-01", "Later Co", "INV-D"); // not due soon
    const pay = await recordPayment(db, w, sessionUser, { documentId: late, amountMinor: 500000n, paidOn: "2026-06-09", method: "upi", note: "" });
    expect(pay.ok).toBe(true);
    await recordPayment(db, w, sessionUser, { documentId: yest, amountMinor: 100000n, paidOn: "2026-06-01", method: "upi", note: "" }); // not yesterday
    const inDay = new Date("2026-06-09T10:00:00+05:30");
    const before = new Date("2026-06-08T23:00:00+05:30");
    await db.insert(schema.documentEmails).values([
      { workspaceId: w, documentId: late, kind: "reminder", toEmail: "a@x.co", status: "sent", createdAt: inDay },
      { workspaceId: w, documentId: yest, kind: "document", toEmail: "a@x.co", status: "sent", createdAt: inDay },
      { workspaceId: w, documentId: yest, kind: "document", toEmail: "a@x.co", status: "failed", error: "x", createdAt: inDay },
      { workspaceId: w, documentId: yest, kind: "document", toEmail: "a@x.co", status: "sent", createdAt: before }, // another day
    ]);
    await db.insert(schema.documentResponses).values({ workspaceId: w, documentId: late, action: "accepted", responderName: "Ravi", totalMinor: 2360000n, currency: "INR", documentUpdatedAt: inDay, createdAt: inDay });
    await db.insert(schema.sendSchedules).values({ workspaceId: w, documentId: yest, toEmail: "c@x.co", replyTo: "o@x.co", baseUrl: "https://app.example.com", sendDate: "2026-06-09", status: "failed", note: "Nothing was sent." });

    const d = await buildDigest(db, w, TODAY, "https://app.example.com/");
    expect(d.dayLabel).toBe("10 Jun 2026");
    expect(d.url).toBe("https://app.example.com/dashboard");
    expect(d.currencies).toHaveLength(1);
    const c = d.currencies[0];
    expect(c.overdueCount).toBe(2);
    expect(c.overdueTotal).toBe("₹41,200.00"); // (23,600 - 5,000 paid) + (23,600 - 1,000 paid)
    expect(c.topOverdue.map((x) => x.number)).toEqual(["INV-A", "INV-B"]); // most overdue first
    expect(c.topOverdue[0]).toMatchObject({ client: "Late Co", detail: "10 days overdue", amount: "₹18,600.00" });
    expect(c.newlyOverdue.map((x) => x.number)).toEqual(["INV-B"]);
    expect(c.dueSoon.map((x) => x.number)).toEqual(["INV-C"]);
    expect(c.dueSoonTotal).toBe("₹23,600.00");
    expect(c.paymentsCount).toBe(1);
    expect(c.paymentsTotal).toBe("₹5,000.00");
    expect(d.emailsSent).toBe(2);
    expect(d.emailsFailed).toBe(1);
    expect(d.scheduledProblems).toEqual([{ number: "INV-B", note: "Nothing was sent." }]);
    expect(d.answers).toEqual([{ number: "INV-A", client: "Late Co", action: "accepted", amount: "₹23,600.00" }]);
  });

  it("never mixes workspaces", async () => {
    const a = await fresh();
    await invoice(a, "2026-05-31", "A Co", "INV-A");
    const b = await fresh();
    const d = await buildDigest(db, b, TODAY, "https://app.example.com");
    expect(d.currencies).toEqual([]);
    expect(digestIsEmpty(d)).toBe(true);
  });

  it("the email names the figures, escapes what people typed, and is one-line", async () => {
    const w = await fresh();
    await invoice(w, "2026-05-31", "Tom & <i>Jerry</i>\nCo", "INV-A");
    const m = digestMessage(await buildDigest(db, w, TODAY, "https://app.example.com"));
    expect(m.subject).toBe("Your daily summary, 10 Jun 2026: ₹23,600.00 overdue");
    expect(m.subject).not.toMatch(/\n/);
    expect(m.text).toContain("INV-A");
    expect(m.text).toContain("10 days overdue");
    expect(m.html).not.toContain("<i>");
    expect(m.html).toContain("Tom &amp;");
    expect(m.html).toContain("https://app.example.com/dashboard");
    expect(m.text).toContain("switch it off");
  });

  it("emails only the owner's own address, once per day, then again the next day", async () => {
    const w = await fresh();
    await invoice(w, "2026-05-31");
    await setDigestEnabled(db, w, sessionUser, true, "https://app.example.com");
    expect(await runDueDigests(db, TODAY)).toMatchObject({ due: 1, sent: 1, quiet: 0, failed: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = bodies()[0];
    expect(body.to).toEqual([`${sessionUser}@example.com`]);
    expect(body.subject).toContain("overdue");
    expect(body.attachments).toBeUndefined();
    expect((await getDigestSetting(db, w)).lastSentOn).toBe(TODAY);
    expect(await runDueDigests(db, TODAY)).toMatchObject({ due: 0, sent: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await runDueDigests(db, "2026-06-11")).toMatchObject({ due: 1, sent: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // It is not a client email, so it never uses up the daily client-email cap or appears in the email log.
    expect(await db.select().from(schema.documentEmails).where(eq(schema.documentEmails.workspaceId, w))).toHaveLength(0);
  });

  it("sends nothing for owners who are off, unverified, or have nothing to report", async () => {
    const off = await fresh();
    await invoice(off, "2026-05-31");
    await setDigestEnabled(db, off, sessionUser, true, "https://app.example.com");
    await setDigestEnabled(db, off, sessionUser, false, "https://app.example.com");
    const unverified = await fresh(false);
    await invoice(unverified, "2026-05-31");
    await setDigestEnabled(db, unverified, sessionUser, true, "https://app.example.com");
    const quiet = await fresh();
    await setDigestEnabled(db, quiet, sessionUser, true, "https://app.example.com");
    expect(await runDueDigests(db, TODAY)).toMatchObject({ due: 1, sent: 0, quiet: 1, failed: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("two runs at the same moment send one email", async () => {
    const w = await fresh();
    await invoice(w, "2026-05-31");
    await setDigestEnabled(db, w, sessionUser, true, "https://app.example.com");
    const [a, b] = await Promise.all([runDueDigests(db, TODAY), runDueDigests(db, TODAY)]);
    expect(a.sent + b.sent).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("a refused send is counted as failed and not retried the same day; no email set up means nothing is claimed", async () => {
    const w = await fresh();
    await invoice(w, "2026-05-31");
    await setDigestEnabled(db, w, sessionUser, true, "https://app.example.com");
    fetchMock.mockResolvedValue(new Response('{"message":"The domain is not verified."}', { status: 403 }));
    expect(await runDueDigests(db, TODAY)).toMatchObject({ due: 1, sent: 0, failed: 1 });
    expect(await runDueDigests(db, TODAY)).toMatchObject({ due: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    delete process.env.EMAIL_FROM;
    expect(await runDueDigests(db, "2026-06-11")).toEqual({ due: 0, sent: 0, quiet: 0, failed: 0, notConfigured: true });
    expect((await getDigestSetting(db, w)).lastSentOn).toBe(TODAY); // not claimed while email is off
  });

  describe("the switch route", () => {
    it("needs a session, a valid body, and records the change", async () => {
      sessionWorkspace = null;
      expect((await PUT(req({ enabled: true }))).status).toBe(401);
      const w = await fresh();
      expect((await PUT(req({ enabled: "yes" }))).status).toBe(422);
      expect((await PUT(req({ enabled: true }))).status).toBe(200);
      expect((await getDigestSetting(db, w)).enabled).toBe(true);
      expect((await PUT(req({ enabled: false }))).status).toBe(200);
      const actions = (await db.select().from(schema.auditLog).where(eq(schema.auditLog.workspaceId, w))).map((x) => x.action);
      expect(actions).toEqual(expect.arrayContaining(["digest.on", "digest.off"]));
      delete process.env.EMAIL_FROM;
      const res = await PUT(req({ enabled: true }));
      expect(res.status).toBe(503);
      expect((await getDigestSetting(db, w)).enabled).toBe(false);
    });
  });

  it("the data export says whether the summary is on", async () => {
    const w = await fresh();
    await setDigestEnabled(db, w, sessionUser, true, "https://app.example.com");
    const out = (await exportAccountData(db, w, sessionUser)) as unknown as { ownerDigest: { enabled: boolean } };
    expect(out.ownerDigest.enabled).toBe(true);
  });

  it("the settings box says what it does, and offers no switch when email is off", () => {
    const on = renderToStaticMarkup(createElement(OwnerDigestForm, { enabled: true, configured: true, email: "me@x.co", lastSentLabel: "10 Jun 2026" }));
    for (const part of ["Daily summary email", "On.", "me@x.co", "about 9 am India time", "never to a client", "Last sent on 10 Jun 2026", "Turn off"]) expect(on).toContain(part);
    const off = renderToStaticMarkup(createElement(OwnerDigestForm, { enabled: false, configured: true, email: "me@x.co", lastSentLabel: null }));
    expect(off).toContain("Turn on");
    const none = renderToStaticMarkup(createElement(OwnerDigestForm, { enabled: false, configured: false, email: "me@x.co", lastSentLabel: null }));
    expect(none).toContain("not switched on");
    expect(none).not.toContain("Turn on");
  });
});
