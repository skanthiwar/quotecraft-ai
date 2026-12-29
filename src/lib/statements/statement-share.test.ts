import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import { createDocument, setDocumentStatus } from "@/lib/documents/repo";
import { prepareDocument } from "@/lib/documents/prepare";
import { recordPayment } from "@/lib/payments/repo";

let db: AppDb;
let sessionWorkspace: string | null = null;
let sessionUser = "sh0";
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("@/lib/auth/session", () => ({
  getSessionFromRequest: async () => (sessionWorkspace ? { user: { id: sessionUser, name: "U", email: "u@example.com" }, workspaceId: sessionWorkspace, role: "owner" } : null),
  unauthorized: () => Response.json({ error: "Your session has ended. Please sign in again." }, { status: 401 }),
}));

import { PublicStatementView } from "@/components/share/public-statement-view";
import { DELETE as shareDelete, POST as sharePost } from "@/app/api/clients/[id]/statement/share/route";
import { GET as pdfGet } from "@/app/api/share/statement/[token]/pdf/route";
import { POST as viewPost } from "@/app/api/share/statement/[token]/view/route";
import { loadPublicStatement } from "./public-statement";
import { createOrRotateStatementShare, findStatementByToken, getStatementShare, MAX_STATEMENT_LINKS, recordStatementView, revokeStatementShare } from "./share";
import { clientStatement } from "./statement";

const form = (price: string, extra: Record<string, string> = {}) => ({ currency: "INR", lines: [{ id: "a", description: "Work", quantity: "1", unitPrice: price }], discountKind: "none", discountValue: "", taxKind: "gst_intra", gstRatePercent: "18", ...extra });
const invoice = (clientId: string, price: string, extra: Record<string, string> = {}) => ({ type: "invoice", clientId, issueDate: "2026-06-01", dueDate: "2026-06-15", clientName: "Northwind", title: "Work", notes: "", form: form(price, extra) });
const ctx = <T>(p: T) => ({ params: Promise.resolve(p) });
const req = (method = "GET", body?: unknown) => new Request("https://app.example.com/x", { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const P = { currency: "INR", from: "2026-04-01", to: "2027-03-31" };

describe("sharing a client statement (real migrations, in-memory Postgres)", () => {
  const ws: string[] = [];
  const client: string[] = [];
  let inv = "";

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    for (let i = 0; i < 3; i++) {
      await db.insert(schema.user).values({ id: `sh${i}`, name: "U", email: `sh${i}@example.com`, emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: `sh${i}` }).returning();
      ws.push(w.id);
      await db.insert(schema.businessProfiles).values({ workspaceId: w.id, businessName: `Studio ${i}` });
      const [c] = await db.insert(schema.clients).values({ workspaceId: w.id, name: "Northwind Traders", city: "Mumbai" }).returning();
      client.push(c.id);
    }
    // 10,000 + 18% = 11,800 billed to client 0, 5,000 received.
    const p = prepareDocument(invoice(client[0], "10000"));
    if (!p.ok) throw new Error("prepare");
    const r = await createDocument(db, ws[0], "sh0", p.doc);
    if (!r.ok) throw new Error("create");
    inv = r.id;
    await setDocumentStatus(db, ws[0], inv, "sent");
    await recordPayment(db, ws[0], "sh0", { documentId: inv, amountMinor: 500_000n, paidOn: "2026-06-10", method: "upi", note: "" });
    // A dollar invoice, so USD exists for this client; a client in workspace 1 with no invoices at all.
    const usd = prepareDocument(invoice(client[0], "100", { currency: "USD", taxKind: "none" }));
    if (!usd.ok) throw new Error("usd");
    const u = await createDocument(db, ws[0], "sh0", usd.doc);
    if (!u.ok) throw new Error("usd create");
    await setDocumentStatus(db, ws[0], u.id, "sent");
  });

  it("makes a long random link for a client that has been billed in that currency, with a real period", async () => {
    const r = await createOrRotateStatementShare(db, ws[0], { clientId: client[0], ...P });
    if (!r.ok) throw new Error("expected a link");
    expect(r.share.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(r.share).toMatchObject({ active: true, viewCount: 0 });
    expect(await getStatementShare(db, ws[0], { clientId: client[0], ...P })).toMatchObject({ token: r.share.token });
    const base = { clientId: client[0] };
    expect(await createOrRotateStatementShare(db, ws[0], { ...base, ...P, currency: "EUR" })).toEqual({ ok: false, reason: "no_invoices" });
    expect(await createOrRotateStatementShare(db, ws[0], { ...base, ...P, from: "2027-03-31", to: "2026-04-01" })).toEqual({ ok: false, reason: "bad_period" });
    expect(await createOrRotateStatementShare(db, ws[0], { ...base, ...P, from: "2026-02-31" })).toEqual({ ok: false, reason: "bad_period" });
    expect(await createOrRotateStatementShare(db, ws[1], { clientId: client[1], ...P })).toEqual({ ok: false, reason: "no_invoices" }); // a client with nothing billed
  });

  it("cannot make or read a link for another workspace's client", async () => {
    expect(await createOrRotateStatementShare(db, ws[2], { clientId: client[0], ...P })).toEqual({ ok: false, reason: "not_found" });
    expect(await getStatementShare(db, ws[2], { clientId: client[0], ...P })).toBeNull();
  });

  it("a new link for the same statement replaces the old one at once, and each period or currency has its own", async () => {
    const a = await createOrRotateStatementShare(db, ws[0], { clientId: client[0], ...P });
    const b = await createOrRotateStatementShare(db, ws[0], { clientId: client[0], ...P });
    if (!a.ok || !b.ok) throw new Error("links");
    expect(b.share.token).not.toBe(a.share.token);
    expect(await findStatementByToken(db, a.share.token)).toBeNull();
    expect(await findStatementByToken(db, b.share.token)).toMatchObject({ clientId: client[0], currency: "INR", from: P.from, to: P.to });
    const other = await createOrRotateStatementShare(db, ws[0], { clientId: client[0], currency: "USD", from: P.from, to: P.to });
    if (!other.ok) throw new Error("usd link");
    expect(await findStatementByToken(db, b.share.token)).not.toBeNull(); // the INR link is untouched
  });

  it("turning it off stops it at once; unknown or malformed tokens find nothing", async () => {
    const r = await createOrRotateStatementShare(db, ws[0], { clientId: client[0], ...P, from: "2026-04-01", to: "2026-09-30" });
    if (!r.ok) throw new Error("link");
    expect(await revokeStatementShare(db, ws[0], { clientId: client[0], ...P, from: "2026-04-01", to: "2026-09-30" })).toBe(true);
    expect(await findStatementByToken(db, r.share.token)).toBeNull();
    expect(await revokeStatementShare(db, ws[2], { clientId: client[0], ...P })).toBe(false); // not theirs
    expect(await findStatementByToken(db, "short")).toBeNull();
    expect(await findStatementByToken(db, "x".repeat(43))).toBeNull();
  });

  it("counts real opens only: not the owner, not a turned-off link, and not twice inside 30 minutes", async () => {
    const r = await createOrRotateStatementShare(db, ws[0], { clientId: client[0], ...P, from: "2026-01-01", to: "2026-12-31" });
    if (!r.ok) throw new Error("link");
    const t = r.share.token;
    expect(await recordStatementView(db, t, ws[0])).toBe("ignored"); // the owner
    expect(await recordStatementView(db, t, null)).toBe("counted");
    expect(await recordStatementView(db, t, ws[2])).toBe("counted"); // someone signed in elsewhere is just a visitor
    const s = (await getStatementShare(db, ws[0], { clientId: client[0], ...P, from: "2026-01-01", to: "2026-12-31" }))!;
    expect(s.viewCount).toBe(1);
    expect(s.firstViewedAt).not.toBeNull();
    await db.update(schema.statementShares).set({ lastViewedAt: new Date(Date.now() - 31 * 60_000) }).where(eq(schema.statementShares.token, t));
    expect(await recordStatementView(db, t, null)).toBe("counted");
    expect((await getStatementShare(db, ws[0], { clientId: client[0], ...P, from: "2026-01-01", to: "2026-12-31" }))!.viewCount).toBe(2);
    await revokeStatementShare(db, ws[0], { clientId: client[0], ...P, from: "2026-01-01", to: "2026-12-31" });
    expect(await recordStatementView(db, t, null)).toBe("ignored");
  });

  it("shows the client the same figures as the owner's own statement, including a payment recorded after the link was made", async () => {
    const r = await createOrRotateStatementShare(db, ws[0], { clientId: client[0], ...P });
    if (!r.ok) throw new Error("link");
    const shared = (await findStatementByToken(db, r.share.token))!;
    const before = (await loadPublicStatement(shared))!;
    const own = await clientStatement(db, ws[0], client[0], "INR", P.from, P.to);
    expect(before.statement).toEqual(own);
    expect(before.statement.closing).toBe(680_000n); // 11,800 less 5,000 received
    expect(before.pdf.seller.name).toBe("Studio 0");
    expect(before.pdf.clientName).toBe("Northwind Traders");
    await recordPayment(db, ws[0], "sh0", { documentId: inv, amountMinor: 100_000n, paidOn: "2026-06-12", method: "cash", note: "" });
    expect((await loadPublicStatement(shared))!.statement.closing).toBe(580_000n); // live, on the same link
    expect((await loadPublicStatement({ ...shared, workspaceId: ws[2] })) ?? null).toBeNull(); // wrong workspace finds no client
  });

  it("the page shows the figures, a download link and the open counter, and nothing that only the owner can open", async () => {
    const r = await createOrRotateStatementShare(db, ws[0], { clientId: client[0], ...P });
    if (!r.ok) throw new Error("link");
    const doc = (await loadPublicStatement((await findStatementByToken(db, r.share.token))!))!;
    const html = renderToStaticMarkup(createElement(PublicStatementView, { doc, token: r.share.token }));
    for (const part of ["Statement of account", "Studio 0", "Northwind Traders", "Mumbai", "₹5,800.00", "Balance due", "Unpaid invoices on"]) expect(html).toContain(part);
    expect(html).toContain(`/api/share/statement/${r.share.token}/pdf`);
    expect(html).not.toContain("/invoices/"); // owner-only pages are never linked
    expect(html).not.toContain("/clients/");
  });

  it("the owner's routes need sign-in, only touch the user's own clients, and check the input", async () => {
    sessionWorkspace = null;
    expect((await sharePost(req("POST", P), ctx({ id: client[0] }))).status).toBe(401);
    sessionWorkspace = ws[2];
    sessionUser = "sh2";
    expect((await sharePost(req("POST", P), ctx({ id: client[0] }))).status).toBe(404);
    sessionWorkspace = ws[0];
    sessionUser = "sh0";
    expect((await sharePost(req("POST", P), ctx({ id: "not-a-uuid" }))).status).toBe(404);
    expect((await sharePost(req("POST", { ...P, from: "nope" }), ctx({ id: client[0] }))).status).toBe(422);
    expect((await sharePost(req("POST", { ...P, currency: "EUR" }), ctx({ id: client[0] }))).status).toBe(422);
    expect((await sharePost(req("POST", { ...P, from: "2027-01-01", to: "2026-01-01" }), ctx({ id: client[0] }))).status).toBe(422);
    const ok = await sharePost(req("POST", { ...P, from: "2025-04-01", to: "2026-03-31" }), ctx({ id: client[0] }));
    expect(ok.status).toBe(200);
    expect((await ok.json()).share.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect((await shareDelete(req("DELETE", { ...P, from: "2025-04-01", to: "2026-03-31" }), ctx({ id: client[0] }))).status).toBe(200);
    expect((await shareDelete(req("DELETE", { ...P, from: "2025-04-01", to: "2026-03-31" }), ctx({ id: client[0] }))).status).toBe(200); // turning off an already-off link is still fine
    expect((await shareDelete(req("DELETE", { ...P, from: "2000-01-01", to: "2000-12-31" }), ctx({ id: client[0] }))).status).toBe(404); // never made
    const actions = (await db.select().from(schema.auditLog).where(eq(schema.auditLog.workspaceId, ws[0]))).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["share.create", "share.revoke"]));
  });

  it("the public PDF is the statement for anyone holding the link, 404 once turned off, and the view route always answers 204", async () => {
    const made = await createOrRotateStatementShare(db, ws[0], { clientId: client[0], ...P });
    if (!made.ok) throw new Error("link");
    const token = made.share.token;
    const res = await pdfGet(req(), ctx({ token }));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toMatch(/statement-Northwind-Traders-2026-04-01-to-2027-03-31\.pdf/);
    expect(Buffer.from(await res.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");
    sessionWorkspace = null;
    expect((await viewPost(req("POST"), ctx({ token }))).status).toBe(204);
    expect((await getStatementShare(db, ws[0], { clientId: client[0], ...P }))!.viewCount).toBe(1);
    expect((await viewPost(req("POST"), ctx({ token: "garbage" }))).status).toBe(204); // reveals nothing
    await revokeStatementShare(db, ws[0], { clientId: client[0], ...P });
    expect((await pdfGet(req(), ctx({ token }))).status).toBe(404);
    expect((await pdfGet(req(), ctx({ token: "garbage" }))).status).toBe(404);
  });

  it("deleting the client deletes its links, and a workspace cannot hold more than the limit", async () => {
    const [c] = await db.insert(schema.clients).values({ workspaceId: ws[2], name: "Temp" }).returning();
    const p = prepareDocument(invoice(c.id, "1000"));
    if (!p.ok) throw new Error("p");
    const d = await createDocument(db, ws[2], "sh2", p.doc);
    if (!d.ok) throw new Error("d");
    await setDocumentStatus(db, ws[2], d.id, "sent");
    const made = await createOrRotateStatementShare(db, ws[2], { clientId: c.id, ...P });
    if (!made.ok) throw new Error("link");
    await db.delete(schema.clients).where(eq(schema.clients.id, c.id));
    expect(await findStatementByToken(db, made.share.token)).toBeNull();

    const existing = await db.select({ n: schema.statementShares.id }).from(schema.statementShares).where(eq(schema.statementShares.workspaceId, ws[2]));
    const filler = Array.from({ length: MAX_STATEMENT_LINKS - existing.length }, (_, i) => ({ workspaceId: ws[2], clientId: client[2], currency: "INR", fromDate: "2000-01-01", toDate: `2001-01-${String((i % 28) + 1).padStart(2, "0")}`, token: `f${String(i).padStart(42, "0")}` }));
    // Same client + currency + period would collide on the unique index, so vary the year too.
    filler.forEach((f, i) => (f.fromDate = `${1900 + Math.floor(i / 28)}-01-01`));
    await db.insert(schema.statementShares).values(filler);
    const p2 = prepareDocument(invoice(client[2], "1000"));
    if (!p2.ok) throw new Error("p2");
    const d2 = await createDocument(db, ws[2], "sh2", p2.doc);
    if (!d2.ok) throw new Error("d2");
    await setDocumentStatus(db, ws[2], d2.id, "sent");
    expect(await createOrRotateStatementShare(db, ws[2], { clientId: client[2], ...P })).toEqual({ ok: false, reason: "limit" });
    // Replacing a link that already exists is not "a new link", so it still works at the limit.
    const first = filler[0];
    expect((await createOrRotateStatementShare(db, ws[2], { clientId: client[2], currency: "INR", from: first.fromDate, to: first.toDate })).ok).toBe(true);
  });
});
