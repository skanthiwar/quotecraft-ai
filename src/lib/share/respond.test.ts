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

let db: AppDb;
let sessionWorkspace: string | null = null;
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/lib/auth/session", () => ({
  getSessionFromRequest: async () => (sessionWorkspace ? { user: { id: "rs0", name: "U", email: "rs0@example.com" }, workspaceId: sessionWorkspace, role: "owner" } : null),
  unauthorized: () => Response.json({ error: "Your session has ended. Please sign in again." }, { status: 401 }),
}));

import { PublicDocumentView } from "@/components/share/public-document-view";
import { ClientResponsePanel } from "@/components/share/client-response-panel";
import { QuoteResponse } from "@/components/share/quote-response";
import { POST as respondPost } from "@/app/api/share/[token]/respond/route";
import { POST as sharePost } from "@/app/api/documents/[id]/share/route";
import { responseEmailMessage } from "@/lib/email/response-email";
import { loadPublicDocument } from "./public-document";
import { answerQuotation, listResponses, quotationExpiry } from "./respond";
import { findByToken } from "./repo";

const form = { currency: "INR", lines: [{ id: "a", description: "Design work", quantity: "2", unitPrice: "10000", hsn: "998314" }], discountKind: "none", discountValue: "", taxKind: "gst_intra", gstRatePercent: "18" };
const ctx = <T>(p: T) => ({ params: Promise.resolve(p) });
const realFetch = globalThis.fetch;
const fetchMock = vi.fn();

const answer = (action: "accepted" | "declined" = "accepted") => ({ action, name: "Ravi Laksh", note: "Go ahead", ip: "1.2.3.4", userAgent: "UA" });
const call = (token: string, body: unknown, ip = "9.9.9.9") =>
  respondPost(new Request("https://app.example.com/x", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body) }), ctx({ token }));
const good = { action: "accepted", name: "Ravi Laksh", note: "", confirm: true };

describe("client accepts or declines a quotation online (real migrations, in-memory Postgres)", () => {
  let ws = "";
  let other = "";
  let n = 0;

  /** A fresh quotation with its own link, so each test is isolated. */
  async function quote(opts: { validUntil?: string | null; status?: "sent" | "draft" | "void"; share?: boolean; type?: "quotation" | "invoice" } = {}) {
    n += 1;
    const type = opts.type ?? "quotation";
    const p = prepareDocument({ type, issueDate: "2019-12-01", ...(type === "quotation" ? { validUntil: opts.validUntil === undefined ? "2099-01-01" : opts.validUntil } : { dueDate: "2026-02-01" }), clientName: `Laksh ${n}`, title: "Site build", notes: "", form } as never);
    if (!p.ok) throw new Error("prepare");
    const r = await createDocument(db, ws, "rs0", p.doc);
    if (!r.ok) throw new Error("create");
    if ((opts.status ?? "sent") !== "draft") await setDocumentStatus(db, ws, r.id, opts.status ?? "sent");
    let token = "";
    if (opts.share !== false) {
      sessionWorkspace = ws;
      const made = await sharePost(new Request("https://app.example.com/x", { method: "POST" }), ctx({ id: r.id }));
      if (made.status === 200) token = (await made.json()).token;
      sessionWorkspace = null;
    }
    return { id: r.id, token };
  }
  const statusOf = async (id: string) => (await db.select().from(schema.documents).where(eq(schema.documents.id, id)))[0];

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    for (const i of [0, 1]) {
      await db.insert(schema.user).values({ id: `rs${i}`, name: "U", email: `rs${i}@example.com`, emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: `rs${i}` }).returning();
      await db.insert(schema.businessProfiles).values({ workspaceId: w.id, businessName: i === 0 ? "Studio Zero" : "Other" });
      if (i === 0) ws = w.id;
      else other = w.id;
    }
  });
  beforeEach(() => {
    delete process.env.RESEND_API_KEY;
    sessionWorkspace = null;
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) => (String(url).startsWith("https://api.resend.com") ? fetchMock(String(url), init) : realFetch(url as never, init)));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("accepting sets the status, stores the snapshot, and leaves the content date alone", async () => {
    const q = await quote();
    const before = await statusOf(q.id);
    const res = await answerQuotation(db, q.token, answer(), null);
    expect(res.ok).toBe(true);
    const after = await statusOf(q.id);
    expect(after.status).toBe("accepted");
    expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
    const [row] = await listResponses(db, ws, q.id);
    expect(row).toMatchObject({ action: "accepted", responderName: "Ravi Laksh", note: "Go ahead", totalMinor: 2360000n, currency: "INR", ip: "1.2.3.4" });
    expect(row.documentUpdatedAt.getTime()).toBe(before.updatedAt.getTime());
  });

  it("declining sets the status to rejected", async () => {
    const q = await quote();
    expect((await answerQuotation(db, q.token, answer("declined"), null)).ok).toBe(true);
    expect((await statusOf(q.id)).status).toBe("rejected");
  });

  it("only works once: a second answer is refused and says what was answered", async () => {
    const q = await quote();
    await answerQuotation(db, q.token, answer(), null);
    expect(await answerQuotation(db, q.token, answer("declined"), null)).toEqual({ ok: false, reason: "answered", answered: "accepted" });
    expect((await listResponses(db, ws, q.id)).length).toBe(1);
  });

  it("two answers at the same moment: exactly one wins", async () => {
    const q = await quote();
    const [a, b] = await Promise.all([answerQuotation(db, q.token, answer("accepted"), null), answerQuotation(db, q.token, answer("declined"), null)]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect((await listResponses(db, ws, q.id)).length).toBe(1);
  });

  it("refuses an expired quotation, and one with no expiry date set uses issue date + 30 days", async () => {
    const q = await quote({ validUntil: "2026-03-01" });
    expect(await answerQuotation(db, q.token, answer(), null, "2026-03-02")).toMatchObject({ ok: false, reason: "expired" });
    expect(await answerQuotation(db, q.token, answer(), null, "2026-03-01")).toMatchObject({ ok: true }); // valid through its last day
    expect(quotationExpiry({ ...JSON.parse(JSON.stringify((await statusOf(q.id)).content)), validUntil: undefined }, new Date())).toBe("2019-12-31");
    const never = await quote({ validUntil: null });
    expect(await answerQuotation(db, never.token, answer(), null, "2099-12-31")).toMatchObject({ ok: true });
  });

  it("refuses the owner's own signed-in visit, a draft, a void one, an invoice, a bad or unknown token", async () => {
    const q = await quote();
    expect(await answerQuotation(db, q.token, answer(), ws)).toMatchObject({ ok: false, reason: "owner" });
    expect(await answerQuotation(db, q.token, answer(), other)).toMatchObject({ ok: true }); // someone else's workspace is just a visitor
    const inv = await quote({ type: "invoice" });
    expect(await answerQuotation(db, inv.token, answer(), null)).toMatchObject({ ok: false, reason: "not_quotation" });
    const v = await quote({ status: "void" });
    expect(await answerQuotation(db, v.token, answer(), null)).toMatchObject({ ok: false, reason: "not_found" });
    expect(await answerQuotation(db, "x".repeat(43), answer(), null)).toMatchObject({ ok: false, reason: "not_found" });
    expect(await answerQuotation(db, "short", answer(), null)).toMatchObject({ ok: false, reason: "not_found" });
  });

  it("a turned-off link, and a quotation the owner moved back to draft, cannot be answered", async () => {
    const q = await quote();
    await db.update(schema.shareLinks).set({ active: false }).where(eq(schema.shareLinks.documentId, q.id));
    expect(await answerQuotation(db, q.token, answer(), null)).toMatchObject({ reason: "not_found" });
    const d = await quote();
    await setDocumentStatus(db, ws, d.id, "draft");
    expect(await answerQuotation(db, d.token, answer(), null)).toMatchObject({ reason: "not_found" });
  });

  it("the owner can reopen it by setting it back to Sent, and the client can answer again", async () => {
    const q = await quote();
    await answerQuotation(db, q.token, answer("declined"), null);
    await setDocumentStatus(db, ws, q.id, "sent");
    expect((await answerQuotation(db, q.token, answer("accepted"), null)).ok).toBe(true);
    expect((await listResponses(db, ws, q.id)).map((r) => r.action)).toEqual(["accepted", "declined"]);
  });

  it("responses are scoped to the workspace", async () => {
    const q = await quote();
    await answerQuotation(db, q.token, answer(), null);
    expect(await listResponses(db, other, q.id)).toEqual([]);
  });

  describe("the route", () => {
    it("saves an answer, writes an audit entry, and answers in plain words on the failures", async () => {
      const q = await quote();
      const ok = await call(q.token, { ...good, name: "  Ravi\u0000 Laksh " }, "7.7.7.1");
      expect(ok.status).toBe(200);
      expect(await ok.json()).toMatchObject({ ok: true, action: "accepted" });
      expect((await listResponses(db, ws, q.id))[0].responderName).toBe("Ravi Laksh");
      const audit = await db.select().from(schema.auditLog).where(eq(schema.auditLog.targetId, q.id));
      expect(audit.map((a) => a.action)).toContain("quotation.client_response");

      const again = await call(q.token, { ...good, action: "declined" }, "7.7.7.2");
      expect(again.status).toBe(409);
      expect(await again.json()).toMatchObject({ reason: "answered", answered: "accepted" });
      expect((await call("x".repeat(43), good, "7.7.7.3")).status).toBe(404);
      const exp = await quote({ validUntil: "2020-01-01" });
      expect((await call(exp.token, good, "7.7.7.4")).status).toBe(410);
      const inv = await quote({ type: "invoice" });
      expect((await call(inv.token, good, "7.7.7.5")).status).toBe(422);
    });

    it("validates the name, the note and the ticked box before touching anything", async () => {
      const q = await quote();
      for (const [body, text] of [
        [{ ...good, name: "A" }, "full name"],
        [{ ...good, name: "x".repeat(121) }, "too long"],
        [{ ...good, note: "x".repeat(501) }, "too long"],
        [{ ...good, confirm: false }, "tick the box"],
        [{ ...good, confirm: undefined }, "tick the box"],
        [{ ...good, action: "maybe" }, ""],
      ] as const) {
        const res = await call(q.token, body, "7.7.8.1");
        expect(res.status).toBe(422);
        expect((await res.json()).error).toContain(text);
      }
      const bad = await respondPost(new Request("https://app.example.com/x", { method: "POST", headers: { "x-forwarded-for": "7.7.8.2" }, body: "{not json" }), ctx({ token: q.token }));
      expect(bad.status).toBe(400);
      expect((await statusOf(q.id)).status).toBe("sent");
      expect(await listResponses(db, ws, q.id)).toEqual([]);
    });

    it("refuses the signed-in owner with 403, and rate-limits a hammered link", async () => {
      const q = await quote();
      sessionWorkspace = ws;
      expect((await call(q.token, good, "7.7.9.1")).status).toBe(403);
      sessionWorkspace = null;
      expect((await statusOf(q.id)).status).toBe("sent");
      const t = await quote();
      let last = 0;
      for (let i = 0; i < 11; i++) last = (await call(t.token, { ...good, confirm: false }, `7.7.9.${10 + i}`)).status;
      expect(last).toBe(429);
      // the per-address limit
      let lastIp = 0;
      for (let i = 0; i < 31; i++) lastIp = (await call(`z${i}`.padEnd(43, "z"), good, "7.7.9.99")).status;
      expect(lastIp).toBe(429);
    });

    it("tells the owner by email when mail is set up, and an email failure never undoes the answer", async () => {
      process.env.RESEND_API_KEY = "re_test_key_123";
      process.env.EMAIL_FROM = "QuoteCraft <noreply@mail.example.com>";
      const q = await quote();
      expect((await call(q.token, { ...good, name: "Ravi <b>Laksh</b>", note: "hi <script>" }, "7.7.6.1")).status).toBe(200);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const sent = JSON.parse((fetchMock.mock.calls[0][1] as { body: string }).body);
      expect(sent.to).toEqual(["rs0@example.com"]);
      expect(sent.subject).toMatch(/accepted/);
      expect(sent.html).not.toContain("<script>");
      expect(sent.html).toContain("/quotations/" + q.id);

      fetchMock.mockResolvedValue(new Response('{"message":"boom"}', { status: 500 }));
      const q2 = await quote();
      expect((await call(q2.token, good, "7.7.6.2")).status).toBe(200);
      expect((await statusOf(q2.id)).status).toBe("accepted");
    });
  });

  describe("the public page and the owner's panel", () => {
    const render = async (id: string, token: string, extra: Record<string, unknown> = {}) => {
      const pub = (await loadPublicDocument((await findByToken(db, token))!))!;
      return { pub, html: renderToStaticMarkup(createElement(PublicDocumentView, { doc: pub, token, beacon: false, ...extra })) };
    };

    it("shows the buttons while open, the answer after, and the expired notice", async () => {
      const q = await quote();
      const open = await render(q.id, q.token);
      expect(open.pub.respond).toEqual({ open: true, expired: false, answer: null });
      expect(open.html).toContain("Accept");
      expect(open.html).toContain("Decline");
      await answerQuotation(db, q.token, answer(), null);
      const done = await render(q.id, q.token);
      expect(done.pub.respond?.open).toBe(false);
      expect(done.pub.respond?.answer).toMatchObject({ action: "accepted", name: "Ravi Laksh" });
      expect(done.html).toContain("Ravi Laksh");
      const old = await quote({ validUntil: "2020-01-01" });
      const exp = await render(old.id, old.token);
      expect(exp.pub.respond).toMatchObject({ open: false, expired: true });
      const inv = await quote({ type: "invoice" });
      expect((await render(inv.id, inv.token)).pub.respond).toBeUndefined();
    });

    it("the form wording names the signer, the total and the client, and claims no legal signature", () => {
      const html = renderToStaticMarkup(createElement(QuoteResponse, { token: "t", sellerName: "Studio Zero", clientName: "Laksh", total: "₹23,600.00", validUntil: "1 Jan 2099", respond: { open: true, expired: false, answer: null }, defaultMode: "accept" }));
      expect(html).toContain("₹23,600.00");
      expect(html).toContain("Laksh");
      expect(html).toMatch(/full name/i);
      expect(html).not.toMatch(/legally binding|digital signature/i);
    });

    it("the owner's panel shows the answer, warns if edited afterwards, and shows nothing before any answer", async () => {
      const q = await quote();
      expect(await ClientResponsePanel({ workspaceId: ws, documentId: q.id, updatedAt: new Date() })).toBeNull();
      await answerQuotation(db, q.token, answer(), null);
      const fresh = renderToStaticMarkup(await ClientResponsePanel({ workspaceId: ws, documentId: q.id, updatedAt: (await statusOf(q.id)).updatedAt }));
      expect(fresh).toContain("Accepted by your client");
      expect(fresh).toContain("Ravi Laksh");
      expect(fresh).toContain("₹23,600.00");
      expect(fresh).not.toContain("edited after");
      const edited = renderToStaticMarkup(await ClientResponsePanel({ workspaceId: ws, documentId: q.id, updatedAt: new Date(Date.now() + 60_000) }));
      expect(edited).toContain("edited after");
      expect(renderToStaticMarkup(await ClientResponsePanel({ workspaceId: other, documentId: q.id, updatedAt: new Date() }) ?? createElement("i"))).not.toContain("Ravi");
    });
  });

  it("the owner's email is one-line in the subject and escapes what the client typed", () => {
    const m = responseEmailMessage({ action: "declined", responderName: "A\nB <i>", note: "<script>x</script>", clientName: "Co\r\nBcc: x", number: "QT-1", title: "T", total: "₹1.00", url: "https://a.example/q/1" });
    expect(m.subject).not.toMatch(/[\r\n]/);
    expect(m.subject).toContain("declined");
    expect(m.html).not.toContain("<script>");
    expect(m.html).not.toContain("<i>");
    expect(m.text).toContain("https://a.example/q/1");
  });
});
