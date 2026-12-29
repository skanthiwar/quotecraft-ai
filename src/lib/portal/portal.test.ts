import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import { exportAccountData } from "@/lib/account/export";
import { recordPayment } from "@/lib/payments/repo";
import { ensureShare, findByToken } from "@/lib/share/repo";
import { portalMessage } from "@/lib/share/share-message";

let db: AppDb;
let sessionWorkspace = "";
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("@/lib/auth/session", () => ({
  getSessionFromRequest: async () => (sessionWorkspace ? { user: { id: "pt0", name: "U", email: "pt0@example.com" }, workspaceId: sessionWorkspace, role: "owner" } : null),
  unauthorized: () => Response.json({ error: "Your session has ended." }, { status: 401 }),
}));

import { GET as openDoc } from "@/app/(public)/portal/[token]/d/[docId]/route";
import { POST as beacon } from "@/app/api/portal/[token]/view/route";
import { DELETE as portalOff, POST as portalOn } from "@/app/api/clients/[id]/portal/route";
import { PublicPortalView } from "@/components/portal/public-portal-view";
import { loadPublicPortal, PORTAL_MAX_ROWS } from "./portal-data";
import { createOrRotatePortal, findPortalByToken, getPortal, MAX_PORTALS, recordPortalView, revokePortal } from "./repo";

const TODAY = "2026-12-29";
const WS: string[] = [];
const CL: Record<string, string> = {};
let n = 0;

async function raw(w: number, o: { client?: string | null; type?: "quotation" | "invoice" | "credit_note" | "proposal"; status?: "draft" | "sent" | "accepted" | "rejected" | "paid" | "void"; total?: bigint; currency?: string; issue?: string; due?: string | null; valid?: string | null; title?: string }) {
  const [row] = await db
    .insert(schema.documents)
    .values({
      workspaceId: WS[w], type: o.type ?? "invoice", number: `X-${++n}`, status: o.status ?? "sent", title: o.title ?? `Doc ${n}`, clientName: "Sample Retail",
      clientId: o.client === undefined ? CL.a : o.client, currency: o.currency ?? "INR", totalMinor: o.total ?? 100000n, createdByUserId: "pt0",
      content: { issueDate: o.issue ?? "2026-12-01", dueDate: o.due === undefined ? "2027-01-10" : o.due, validUntil: o.valid === undefined ? "2027-01-31" : o.valid },
    })
    .returning({ id: schema.documents.id });
  return row.id;
}

beforeAll(async () => {
  const pg = drizzle(new PGlite(), { schema });
  await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  db = pg as unknown as AppDb;
  await db.insert(schema.user).values({ id: "pt0", name: "U", email: "pt0@example.com", emailVerified: true });
  for (let i = 0; i < 6; i++) {
    const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: "pt0" }).returning();
    WS.push(w.id);
    await db.insert(schema.businessProfiles).values({ workspaceId: w.id, businessName: `Studio ${i}` });
  }
});

const mkClient = async (w: number, name: string) => {
  const [c] = await db.insert(schema.clients).values({ workspaceId: WS[w], name }).returning({ id: schema.clients.id });
  return c.id;
};
const portalFor = async (w: number, clientId: string) => {
  const r = await createOrRotatePortal(db, WS[w], clientId);
  if (!r.ok) throw new Error("no portal");
  return { token: r.portal.token, shared: { workspaceId: WS[w], clientId } };
};

describe("client portal data (real migrations, in-memory Postgres)", () => {
  it("lists only this client's issued quotations, invoices and credit notes", async () => {
    CL.a = await mkClient(0, "Sample Retail");
    CL.b = await mkClient(0, "Other Co");
    const inv = await raw(0, { due: "2027-01-10" });
    await raw(0, { status: "draft" });
    await raw(0, { status: "void" });
    await raw(0, { type: "proposal", status: "sent" });
    await raw(0, { client: CL.b });
    await raw(0, { client: null });
    const quote = await raw(0, { type: "quotation", status: "sent", valid: "2027-01-31" });
    const cn = await raw(0, { type: "credit_note", status: "sent" });
    const { shared } = await portalFor(0, CL.a);
    const p = (await loadPublicPortal(shared, TODAY))!;
    const ids = [...p.open, ...p.recent].map((r) => r.id).sort();
    expect(ids).toEqual([inv, quote, cn].sort());
    expect(p.business).toBe("Studio 0");
    expect(p.clientName).toBe("Sample Retail");
    expect(p.open.map((r) => r.id).sort()).toEqual([inv, quote].sort());
    expect(p.recent.map((r) => r.id)).toEqual([cn]);
  });

  it("splits open items from history, orders overdue first, and totals each currency from the saved figures", async () => {
    const c = await mkClient(1, "Sample Retail");
    CL.a = c;
    const late = await raw(1, { total: 50000n, due: "2026-12-10" }); // 19 days late
    const later = await raw(1, { total: 70000n, due: "2026-11-20" }); // 39 days late
    const soon = await raw(1, { total: 30000n, due: "2027-01-05" });
    const usd = await raw(1, { total: 20000n, currency: "USD", due: "2027-01-15" });
    const paid = await raw(1, { status: "paid", total: 90000n, issue: "2026-10-01" });
    const accepted = await raw(1, { type: "quotation", status: "accepted", issue: "2026-11-01", valid: "2026-12-31" });
    const expired = await raw(1, { type: "quotation", status: "sent", issue: "2026-09-01", valid: "2026-10-01" });
    const { shared } = await portalFor(1, c);
    const p = (await loadPublicPortal(shared, TODAY))!;
    expect(p.open.slice(0, 2).map((r) => r.id)).toEqual([later, late]); // most overdue first
    expect(p.open.map((r) => r.id)).toEqual(expect.arrayContaining([soon, usd]));
    expect(p.open.find((r) => r.id === later)).toMatchObject({ statusLabel: "Overdue", tone: "danger", amount: "₹700.00", amountNote: "still to pay" });
    expect(p.recent.map((r) => r.id)).toEqual(expect.arrayContaining([paid, accepted, expired]));
    expect(p.recent.find((r) => r.id === expired)!.statusLabel).toBe("Expired");
    expect(p.recent.find((r) => r.id === accepted)!.statusLabel).toBe("Accepted");
    expect(p.totals).toEqual([
      { currency: "INR", outstanding: "₹1,500.00", invoiceCount: 3, overdueCount: 2, overdue: "₹1,200.00" },
      { currency: "USD", outstanding: expect.stringContaining("200.00"), invoiceCount: 1, overdueCount: 0, overdue: expect.stringContaining("0.00") },
    ]);
  });

  it("uses payments to reduce what is owed, and moves a fully paid invoice to history", async () => {
    const c = await mkClient(2, "Sample Retail");
    CL.a = c;
    const half = await raw(2, { total: 100000n });
    const full = await raw(2, { total: 100000n });
    expect((await recordPayment(db, WS[2], "pt0", { documentId: half, amountMinor: 40000n, paidOn: "2026-12-20", method: "upi", note: "" })).ok).toBe(true);
    expect((await recordPayment(db, WS[2], "pt0", { documentId: full, amountMinor: 100000n, paidOn: "2026-12-20", method: "upi", note: "" })).ok).toBe(true);
    const { shared } = await portalFor(2, c);
    const p = (await loadPublicPortal(shared, TODAY))!;
    expect(p.open.map((r) => [r.id, r.amount])).toEqual([[half, "₹600.00"]]);
    expect(p.recent.map((r) => [r.id, r.statusLabel])).toEqual([[full, "Paid"]]);
    expect(p.totals[0]).toMatchObject({ outstanding: "₹600.00", invoiceCount: 1 });
  });

  it("keeps 12 months of history and every open item, and caps the rows with open items first", async () => {
    const c = await mkClient(3, "Sample Retail");
    CL.a = c;
    const old = await raw(3, { status: "paid", issue: "2025-12-28" }); // just over 12 months
    const edge = await raw(3, { status: "paid", issue: "2025-12-29" }); // exactly 12 months
    const oldOpen = await raw(3, { issue: "2024-01-01", due: "2024-02-01" });
    const { shared } = await portalFor(3, c);
    let p = (await loadPublicPortal(shared, TODAY))!;
    expect(p.recent.map((r) => r.id)).toEqual([edge]);
    expect(p.open.map((r) => r.id)).toEqual([oldOpen]);
    expect(p.recent.map((r) => r.id)).not.toContain(old);
    for (let i = 0; i < 60; i++) await raw(3, { status: "paid", issue: `2026-1${i % 3}-0${1 + (i % 9)}` });
    p = (await loadPublicPortal(shared, TODAY))!;
    expect(p.open.length + p.recent.length).toBe(PORTAL_MAX_ROWS);
    expect(p.open.map((r) => r.id)).toEqual([oldOpen]);
    expect(p.hidden).toBe(1 + 60 + 1 - PORTAL_MAX_ROWS);
  });

  it("leaves out a document whose own link the owner turned off", async () => {
    const c = await mkClient(4, "Sample Retail");
    CL.a = c;
    const shown = await raw(4, {});
    const hidden = await raw(4, {});
    await db.insert(schema.shareLinks).values({ workspaceId: WS[4], documentId: hidden, token: "t".repeat(43), active: false });
    const { shared } = await portalFor(4, c);
    expect((await loadPublicPortal(shared, TODAY))!.open.map((r) => r.id)).toEqual([shown]);
  });

  it("is empty, not an error, for a client with nothing issued; unavailable if the client is gone", async () => {
    const c = await mkClient(5, "Nobody");
    const { shared } = await portalFor(5, c);
    expect(await loadPublicPortal(shared, TODAY)).toMatchObject({ open: [], recent: [], totals: [], hidden: 0 });
    await db.delete(schema.clients).where(eq(schema.clients.id, c));
    expect(await loadPublicPortal(shared, TODAY)).toBeNull();
  });
});

describe("client portal link", () => {
  it("makes, replaces and turns off a link; only this workspace's client; one per client", async () => {
    const c = await mkClient(0, "Linky");
    expect(await createOrRotatePortal(db, WS[1], c)).toEqual({ ok: false, reason: "not_found" });
    expect(await getPortal(db, WS[0], c)).toBeNull();
    const a = await createOrRotatePortal(db, WS[0], c);
    if (!a.ok) throw new Error("x");
    expect(a.portal.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await findPortalByToken(db, a.portal.token)).toEqual({ workspaceId: WS[0], clientId: c });
    const b = await createOrRotatePortal(db, WS[0], c);
    if (!b.ok) throw new Error("x");
    expect(b.portal.token).not.toBe(a.portal.token);
    expect(await findPortalByToken(db, a.portal.token)).toBeNull();
    expect(await db.select().from(schema.clientPortals).where(eq(schema.clientPortals.clientId, c))).toHaveLength(1);
    expect(await revokePortal(db, WS[0], c)).toBe(true);
    expect(await findPortalByToken(db, b.portal.token)).toBeNull();
    expect(await revokePortal(db, WS[1], c)).toBe(false);
    expect(await findPortalByToken(db, "short")).toBeNull();
    const back = await createOrRotatePortal(db, WS[0], c);
    expect(back.ok && back.portal.active).toBe(true);
  });

  it("stops making portals at the limit", async () => {
    const w = (await db.insert(schema.workspaces).values({ name: "Full", ownerUserId: "pt0" }).returning())[0].id;
    const ids = await db.insert(schema.clients).values(Array.from({ length: MAX_PORTALS + 1 }, (_, i) => ({ workspaceId: w, name: `C${i}` }))).returning({ id: schema.clients.id });
    await db.insert(schema.clientPortals).values(ids.slice(0, MAX_PORTALS).map((x, i) => ({ workspaceId: w, clientId: x.id, token: `${String(i).padStart(3, "0")}${"p".repeat(40)}` })));
    expect(await createOrRotatePortal(db, w, ids[MAX_PORTALS].id)).toEqual({ ok: false, reason: "limit" });
    expect((await createOrRotatePortal(db, w, ids[0].id)).ok).toBe(true); // replacing an existing one is still fine
  });

  it("counts opens like a document link: real visits only, 30 minutes apart, never the owner's own", async () => {
    const c = await mkClient(0, "Counted");
    const { token } = await portalFor(0, c);
    expect(await recordPortalView(db, token, WS[0])).toBe("ignored");
    expect(await recordPortalView(db, token, null)).toBe("counted");
    expect(await recordPortalView(db, token, null)).toBe("counted"); // within 30 minutes: refreshes "last viewed" only
    expect((await getPortal(db, WS[0], c))!.viewCount).toBe(1);
    expect(await recordPortalView(db, "x".repeat(43), null)).toBe("ignored");
    sessionWorkspace = "";
    const res = await beacon(new Request("https://app.example.com/api/portal/x/view", { method: "POST", headers: { "x-forwarded-for": "1.2.3.4" } }), { params: Promise.resolve({ token }) });
    expect(res.status).toBe(204);
  });
});

describe("opening a document from the portal", () => {
  const open = (token: string, docId: string, ip = "5.5.5.5") => openDoc(new Request(`https://app.example.com/portal/${token}/d/${docId}`, { headers: { "x-forwarded-for": ip } }), { params: Promise.resolve({ token, docId }) });

  it("sends the client to that document's own link, making it if needed and never replacing one already sent", async () => {
    const c = await mkClient(0, "Opener");
    CL.a = c;
    const doc = await raw(0, {});
    const { token } = await portalFor(0, c);
    const r1 = await open(token, doc);
    expect(r1.status).toBe(302);
    const loc = r1.headers.get("location")!;
    expect(loc).toMatch(/^\/share\/[A-Za-z0-9_-]{43}$/);
    expect((await findByToken(db, loc.split("/")[2]))!.document.id).toBe(doc);
    const r2 = await open(token, doc);
    expect(r2.headers.get("location")).toBe(loc); // same address: nothing was replaced
    expect(await ensureShare(db, WS[0], doc)).toBe(loc.split("/")[2]);
  });

  it("refuses another client's document, another workspace's, a draft, a turned-off document, a bad id and a bad portal link", async () => {
    const c = await mkClient(0, "Guard");
    const other = await mkClient(0, "Guard Other");
    CL.a = c;
    const mine = await raw(0, {});
    const theirs = await raw(0, { client: other });
    const draft = await raw(0, { status: "draft" });
    const off = await raw(0, {});
    await db.insert(schema.shareLinks).values({ workspaceId: WS[0], documentId: off, token: "o".repeat(43), active: false });
    const foreignWs = await raw(1, {});
    const { token } = await portalFor(0, c);
    expect((await open(token, mine)).status).toBe(302);
    for (const id of [theirs, draft, off, foreignWs, "not-a-uuid", crypto.randomUUID()]) expect((await open(token, id)).status).toBe(404);
    expect((await open("z".repeat(43), mine)).status).toBe(404);
    expect(await db.select().from(schema.shareLinks).where(eq(schema.shareLinks.documentId, theirs))).toHaveLength(0); // no link was made for a refused document
    await revokePortal(db, WS[0], c);
    expect((await open(token, mine)).status).toBe(404);
  });

  it("limits one address that keeps asking", async () => {
    const c = await mkClient(0, "Flood");
    CL.a = c;
    const doc = await raw(0, {});
    const { token } = await portalFor(0, c);
    let last = 0;
    for (let i = 0; i < 125; i++) last = (await open(token, doc, "8.8.4.4")).status;
    expect(last).toBe(429);
    expect((await open(token, doc, "8.8.8.8")).status).toBe(302);
  });
});

describe("owner routes, page and export", () => {
  const call = (fn: typeof portalOn, id: string) => fn(new Request(`https://app.example.com/api/clients/${id}/portal`, { method: "POST" }), { params: Promise.resolve({ id }) });

  it("make and turn off need a session, only work on this workspace's clients, and are written to the activity log", async () => {
    const c = await mkClient(0, "Owner route");
    sessionWorkspace = "";
    expect((await call(portalOn, c)).status).toBe(401);
    expect((await call(portalOff, c)).status).toBe(401);
    sessionWorkspace = WS[1];
    expect((await call(portalOn, c)).status).toBe(404);
    expect((await call(portalOn, "nope")).status).toBe(404);
    sessionWorkspace = WS[0];
    expect((await call(portalOff, c)).status).toBe(404); // nothing to turn off yet
    const made = await call(portalOn, c);
    expect(made.status).toBe(200);
    expect((await made.json()).portal.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect((await call(portalOff, c)).status).toBe(200);
    const actions = (await db.select().from(schema.auditLog).where(eq(schema.auditLog.workspaceId, WS[0]))).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["portal.create", "portal.revoke"]));
    sessionWorkspace = "";
  });

  it("the page lists documents as plain links to the open route, and the export has no portal token", async () => {
    const c = await mkClient(0, "Page");
    CL.a = c;
    const doc = await raw(0, { title: "Logo & brand" });
    const { token, shared } = await portalFor(0, c);
    const portal = (await loadPublicPortal(shared, TODAY))!;
    const html = renderToStaticMarkup(createElement(PublicPortalView, { portal, token, beacon: false }));
    expect(html).toContain("Your documents");
    expect(html).toContain(`href="/portal/${token}/d/${doc}"`);
    expect(html).toContain("Logo &amp; brand");
    expect(html).toContain("Contact Studio 0 directly before you pay anything");
    const data = await exportAccountData(db, WS[0], "pt0");
    const portals = (data as { clientPortals: Record<string, unknown>[] }).clientPortals;
    expect(portals.length).toBeGreaterThan(0);
    expect(JSON.stringify(portals)).not.toContain(token);
    expect(Object.keys(portals[0])).not.toContain("token");
  });

  it("the ready message has fixed polite wording and one line per field", () => {
    const m = portalMessage({ clientName: "Asha\nRao", business: "Studio\n9" }, "https://x.example/portal/abc");
    expect(m).toContain("Hi Asha Rao,");
    expect(m).toContain("documents from Studio 9");
    expect(m).toContain("https://x.example/portal/abc");
    expect(m).not.toMatch(/overdue|legal|penalty|fee/i);
  });
});
