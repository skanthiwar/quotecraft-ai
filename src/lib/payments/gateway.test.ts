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
import { exportAccountData } from "@/lib/account/export";
import { createDocument, setDocumentStatus } from "@/lib/documents/repo";
import { prepareDocument } from "@/lib/documents/prepare";
import { createOrRotateShare, findByToken } from "@/lib/share/repo";
import { loadPublicDocument } from "@/lib/share/public-document";
import { recordPayment, listPayments } from "./repo";
import { decryptSecret, encryptSecret, gatewayAvailable } from "./gateway-crypto";
import { connectGateway, disconnectGateway, getGatewayStatus, listGatewayPayments, setGatewayEnabled, startPayNow } from "./gateway";
import { GatewayForm } from "@/components/settings/gateway-form";
import { PayNow } from "@/components/share/pay-now";

let db: AppDb;
let sessionWorkspace: string | null = null;
let sessionUser = "gw0";
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/lib/auth/session", () => ({
  getSessionFromRequest: async () => (sessionWorkspace ? { user: { id: sessionUser, name: "U", email: `${sessionUser}@example.com` }, workspaceId: sessionWorkspace, role: "owner" } : null),
  unauthorized: () => Response.json({ error: "Your session has ended. Please sign in again." }, { status: 401 }),
}));
import { POST as connectRoute, PUT as enableRoute, DELETE as disconnectRoute } from "@/app/api/settings/gateway/route";
import { POST as payRoute } from "@/app/api/share/[token]/pay/route";
import { POST as webhookRoute } from "@/app/api/payments/webhook/[hook]/route";

const ENC_KEY = "test-encryption-key-that-is-long-enough-1234";
const KEY_ID = "rzp_test_AbCdEfGh1234";
const KEY_SECRET = "super-secret-key-value-9876";
const realFetch = globalThis.fetch;
const rzp = vi.fn();
const form = { currency: "INR", lines: [{ id: "a", description: "Design work", quantity: "2", unitPrice: "10000" }], discountKind: "none", discountValue: "", taxKind: "gst_intra", gstRatePercent: "18" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
const post = (url: string, body?: unknown, headers: Record<string, string> = {}) => new Request(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });

describe("owner's own Razorpay: Pay now (real migrations, in-memory Postgres, stubbed Razorpay)", () => {
  let n = 0;
  async function owner() {
    n += 1;
    sessionUser = `gw${n}`;
    await db.insert(schema.user).values({ id: sessionUser, name: "U", email: `${sessionUser}@example.com`, emailVerified: true });
    const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: sessionUser }).returning();
    await db.insert(schema.businessProfiles).values({ workspaceId: w.id, businessName: "Studio Zero" });
    sessionWorkspace = w.id;
    return { ws: w.id, user: sessionUser };
  }
  async function invoice(ws: string, user: string, o: { currency?: string; send?: boolean } = {}) {
    const p = prepareDocument({ type: "invoice", issueDate: "2026-12-01", dueDate: "2026-12-30", clientName: "Sample Retail", title: "Site", notes: "", form: { ...form, currency: o.currency ?? "INR" } } as never);
    if (!p.ok) throw new Error("prepare");
    const r = await createDocument(db, ws, user, p.doc);
    if (!r.ok) throw new Error("create");
    await setDocumentStatus(db, ws, r.id, "sent");
    const sh = await createOrRotateShare(db, ws, r.id);
    if (!sh.ok) throw new Error("share");
    if (o.send === false) await db.update(schema.documents).set({ status: "draft" }).where(eq(schema.documents.id, r.id));
    return { id: r.id, token: sh.share.token as string };
  }
  async function connected() {
    const o = await owner();
    const c = await connectGateway(db, o.ws, o.user, { keyId: KEY_ID, keySecret: KEY_SECRET });
    if (!c.ok) throw new Error("connect " + c.message);
    return { ...o, hook: c.hookToken, secret: c.webhookSecret };
  }
  const sign = (body: string, secret: string) => createHmac("sha256", secret).update(body).digest("hex");
  const paidEvent = (linkId: string, amount: number, o: { payment?: string; method?: string; event?: string } = {}) =>
    JSON.stringify({ event: o.event ?? "payment_link.paid", payload: { payment_link: { entity: { id: linkId, amount_paid: amount, status: "paid" } }, payment: { entity: { id: o.payment ?? "pay_TEST1", method: o.method ?? "upi" } } } });
  const hit = (hook: string, body: string, sig: string | null) => webhookRoute(new Request(`https://app.example.com/api/payments/webhook/${hook}`, { method: "POST", body, headers: sig ? { "x-razorpay-signature": sig } : {} }), { params: Promise.resolve({ hook }) });
  const pay = (token: string) => payRoute(post(`https://app.example.com/api/share/${token}/pay`), { params: Promise.resolve({ token }) });

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
  });
  beforeEach(() => {
    process.env.GATEWAY_ENCRYPTION_KEY = ENC_KEY;
    rzp.mockReset();
    let k = 0;
    rzp.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes("/payment_links?count=1")) {
        const auth = (init?.headers as Record<string, string>).Authorization;
        return auth === `Basic ${Buffer.from(`${KEY_ID}:${KEY_SECRET}`).toString("base64")}` ? json({ items: [] }) : json({ error: {} }, 401);
      }
      k += 1;
      return json({ id: `plink_${n}_${k}`, short_url: `https://rzp.io/i/pay${n}${k}`, status: "created" });
    });
    vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) => (String(url).startsWith("https://api.razorpay.com") ? rzp(String(url), init) : realFetch(url as never, init)));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("encrypts secrets: round trip, tamper and wrong key detected, no key = off", () => {
    const e = encryptSecret("hello-secret", ENC_KEY);
    expect(e).not.toContain("hello-secret");
    expect(decryptSecret(e, ENC_KEY)).toBe("hello-secret");
    expect(encryptSecret("hello-secret", ENC_KEY)).not.toBe(e); // fresh nonce every time
    expect(decryptSecret(e.slice(0, -2) + "AA", ENC_KEY)).toBeNull();
    expect(decryptSecret(e, "another-key-that-is-long-enough-5678-xyz")).toBeNull();
    expect(gatewayAvailable("short")).toBe(false);
    expect(() => encryptSecret("x", "short")).toThrow();
  });

  it("connect: tests the keys first, stores them encrypted, shows the webhook secret once", async () => {
    const o = await owner();
    expect(await connectGateway(db, o.ws, o.user, { keyId: "nope", keySecret: KEY_SECRET })).toMatchObject({ ok: false, reason: "bad_format" });
    expect(await connectGateway(db, o.ws, o.user, { keyId: KEY_ID, keySecret: "wrong-secret-value-1" })).toMatchObject({ ok: false, reason: "bad_keys" });
    expect((await getGatewayStatus(db, o.ws)).connected).toBe(false);
    const c = await connectGateway(db, o.ws, o.user, { keyId: KEY_ID, keySecret: KEY_SECRET });
    expect(c).toMatchObject({ ok: true, mode: "test" });
    const [row] = await db.select().from(schema.paymentGateways).where(eq(schema.paymentGateways.workspaceId, o.ws));
    expect(row.keySecretEnc).not.toContain(KEY_SECRET);
    expect(decryptSecret(row.keySecretEnc)).toBe(KEY_SECRET);
    expect(row.webhookSecretEnc).not.toContain((c as { webhookSecret: string }).webhookSecret);
    const status = await getGatewayStatus(db, o.ws);
    expect(JSON.stringify(status)).not.toContain(KEY_SECRET);
    expect(status.keyHint).toBe("rzp_test_…1234");
  });

  it("is off without the server's encryption key", async () => {
    const o = await owner();
    delete process.env.GATEWAY_ENCRYPTION_KEY;
    expect(await connectGateway(db, o.ws, o.user, { keyId: KEY_ID, keySecret: KEY_SECRET })).toMatchObject({ ok: false, reason: "unavailable" });
    expect((await getGatewayStatus(db, o.ws)).available).toBe(false);
  });

  it("the settings routes need a sign-in, never echo the secret, and reconnecting rotates the webhook", async () => {
    const o = await owner();
    sessionWorkspace = null;
    expect((await connectRoute(post("https://app.example.com/api/settings/gateway", { keyId: KEY_ID, keySecret: KEY_SECRET }))).status).toBe(401);
    sessionWorkspace = o.ws;
    const r = await connectRoute(post("https://app.example.com/api/settings/gateway", { keyId: KEY_ID, keySecret: KEY_SECRET }));
    const body = await r.json();
    expect(r.status).toBe(200);
    expect(JSON.stringify(body)).not.toContain(KEY_SECRET);
    expect(body.webhookSecret).toBeTruthy();
    const again = await (await connectRoute(post("https://app.example.com/api/settings/gateway", { keyId: KEY_ID, keySecret: KEY_SECRET }))).json();
    expect(again.hookToken).not.toBe(body.hookToken);
    expect((await enableRoute(new Request("https://app.example.com/api/settings/gateway", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: false }) }))).status).toBe(200);
    expect((await getGatewayStatus(db, o.ws)).enabled).toBe(false);
    expect((await disconnectRoute(new Request("https://app.example.com/api/settings/gateway", { method: "DELETE" }))).status).toBe(200);
    expect((await getGatewayStatus(db, o.ws)).connected).toBe(false);
  });

  it("Pay now makes a Razorpay link for exactly the saved balance, with the owner's keys, and reuses it", async () => {
    const g = await connected();
    const inv = await invoice(g.ws, g.user);
    const r = await pay(inv.token);
    const b = await r.json();
    expect(r.status).toBe(200);
    expect(b.url).toMatch(/^https:\/\/rzp\.io\//);
    const call = rzp.mock.calls.find((c) => String(c[0]).endsWith("/payment_links") && c[1]?.method === "POST")!;
    const sent = JSON.parse(call[1]!.body as string);
    expect(sent.amount).toBe(2360000); // ₹23,600.00 from the stored total, in paise
    expect(sent).toMatchObject({ currency: "INR", accept_partial: false });
    expect(sent.callback_url).toBe(`https://app.example.com/share/${inv.token}`);
    expect((call[1]!.headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from(`${KEY_ID}:${KEY_SECRET}`).toString("base64")}`);
    const again = await (await pay(inv.token)).json();
    expect(again.url).toBe(b.url);
    expect(rzp.mock.calls.filter((c) => String(c[0]).endsWith("/payment_links") && c[1]?.method === "POST")).toHaveLength(1);
  });

  it("the browser cannot choose the amount, and a part-paid invoice asks for the balance only", async () => {
    const g = await connected();
    const inv = await invoice(g.ws, g.user);
    await recordPayment(db, g.ws, g.user, { documentId: inv.id, amountMinor: 1000000n, paidOn: "2026-12-10", method: "cash", note: "" });
    await payRoute(post(`https://app.example.com/api/share/${inv.token}/pay`, { amount: "1" }), { params: Promise.resolve({ token: inv.token }) });
    const call = rzp.mock.calls.find((c) => String(c[0]).endsWith("/payment_links") && c[1]?.method === "POST")!;
    expect(JSON.parse(call[1]!.body as string).amount).toBe(1360000);
  });

  it("refuses when it should: not connected, switched off, draft, paid, not rupees, not an invoice, bad link", async () => {
    const o = await owner();
    const a = await invoice(o.ws, o.user);
    expect(await startPayNow(db, a.token, "https://x.example")).toMatchObject({ ok: false, reason: "unavailable" });
    await connectGateway(db, o.ws, o.user, { keyId: KEY_ID, keySecret: KEY_SECRET });
    await setGatewayEnabled(db, o.ws, false);
    expect(await startPayNow(db, a.token, "https://x.example")).toMatchObject({ ok: false, reason: "unavailable" });
    await setGatewayEnabled(db, o.ws, true);
    const usd = await invoice(o.ws, o.user, { currency: "USD" });
    expect(await startPayNow(db, usd.token, "https://x.example")).toMatchObject({ ok: false, reason: "currency" });
    const draft = await invoice(o.ws, o.user, { send: false });
    expect(await startPayNow(db, draft.token, "https://x.example")).toMatchObject({ ok: false, reason: "not_found" });
    expect(await startPayNow(db, "short", "https://x.example")).toMatchObject({ ok: false, reason: "not_found" });
    await recordPayment(db, o.ws, o.user, { documentId: a.id, amountMinor: 2360000n, paidOn: "2026-12-10", method: "cash", note: "" });
    expect(await startPayNow(db, a.token, "https://x.example")).toMatchObject({ ok: false, reason: "paid" });
    rzp.mockResolvedValue(json({}, 500));
    const b = await invoice(o.ws, o.user);
    expect(await startPayNow(db, b.token, "https://x.example")).toMatchObject({ ok: false, reason: "failed" });
  });

  it("one owner's Razorpay is never used for another owner's invoice", async () => {
    const a = await connected();
    const b = await owner(); // no gateway
    const inv = await invoice(b.ws, b.user);
    expect(await startPayNow(db, inv.token, "https://x.example")).toMatchObject({ ok: false, reason: "unavailable" });
    expect(a.ws).not.toBe(b.ws);
  });

  it("webhook: a signed 'paid' message records a normal payment once, and the invoice becomes Paid", async () => {
    const g = await connected();
    const inv = await invoice(g.ws, g.user);
    await pay(inv.token);
    const [row] = await listGatewayPayments(db, g.ws, inv.id);
    const body = paidEvent(row.linkId, 2360000, { method: "netbanking" });
    const r = await hit(g.hook, body, sign(body, g.secret));
    expect(await r.json()).toMatchObject({ ok: true, outcome: "recorded" });
    const pays = await listPayments(db, g.ws, inv.id);
    expect(pays).toHaveLength(1);
    expect(pays[0]).toMatchObject({ amountMinor: 2360000n, method: "bank_transfer" });
    expect(pays[0].note).toContain("pay_TEST1");
    const [d] = await db.select({ status: schema.documents.status }).from(schema.documents).where(eq(schema.documents.id, inv.id));
    expect(d.status).toBe("paid");
    // replays and retries do nothing
    expect(await (await hit(g.hook, body, sign(body, g.secret))).json()).toMatchObject({ outcome: "duplicate" });
    expect(await listPayments(db, g.ws, inv.id)).toHaveLength(1);
    const [after] = await listGatewayPayments(db, g.ws, inv.id);
    expect(after).toMatchObject({ status: "paid", razorpayPaymentId: "pay_TEST1" });
    expect(after.recordedPaymentId).toBeTruthy();
  });

  it("webhook: two simultaneous deliveries still record one payment", async () => {
    const g = await connected();
    const inv = await invoice(g.ws, g.user);
    await pay(inv.token);
    const [row] = await listGatewayPayments(db, g.ws, inv.id);
    const body = paidEvent(row.linkId, 2360000);
    await Promise.all([hit(g.hook, body, sign(body, g.secret)), hit(g.hook, body, sign(body, g.secret))]);
    expect(await listPayments(db, g.ws, inv.id)).toHaveLength(1);
  });

  it("webhook: bad or missing signature, wrong secret, unknown address, junk are refused", async () => {
    const g = await connected();
    const other = await connected();
    const inv = await invoice(g.ws, g.user);
    await pay(inv.token);
    const [row] = await listGatewayPayments(db, g.ws, inv.id);
    const body = paidEvent(row.linkId, 2360000);
    expect((await hit(g.hook, body, null)).status).toBe(401);
    expect((await hit(g.hook, body, "deadbeef")).status).toBe(401);
    expect((await hit(g.hook, body, sign(body, other.secret))).status).toBe(401); // another owner's secret
    expect((await hit(g.hook, body, sign(body + " ", g.secret))).status).toBe(401); // body changed after signing
    expect((await hit("x".repeat(30), body, sign(body, g.secret))).status).toBe(404);
    expect((await hit("short", body, "x")).status).toBe(404);
    expect((await hit(g.hook, "not json", sign("not json", g.secret))).status).toBe(400);
    expect(await listPayments(db, g.ws, inv.id)).toHaveLength(0);
  });

  it("webhook: a link made for ANOTHER owner cannot be used to record a payment on this one", async () => {
    const a = await connected();
    const b = await connected();
    const invA = await invoice(a.ws, a.user);
    sessionWorkspace = a.ws;
    await pay(invA.token);
    const [row] = await listGatewayPayments(db, a.ws, invA.id);
    const body = paidEvent(row.linkId, 2360000);
    expect(await (await hit(b.hook, body, sign(body, b.secret))).json()).toMatchObject({ outcome: "ignored" });
    expect(await listPayments(db, a.ws, invA.id)).toHaveLength(0);
  });

  it("webhook: a different amount, or an invoice settled meanwhile, is flagged for the owner, never guessed", async () => {
    const g = await connected();
    const inv = await invoice(g.ws, g.user);
    await pay(inv.token);
    const [row] = await listGatewayPayments(db, g.ws, inv.id);
    const wrong = paidEvent(row.linkId, 100);
    expect(await (await hit(g.hook, wrong, sign(wrong, g.secret))).json()).toMatchObject({ outcome: "needs_review" });
    expect(await listPayments(db, g.ws, inv.id)).toHaveLength(0);
    expect((await listGatewayPayments(db, g.ws, inv.id))[0]).toMatchObject({ status: "needs_review" });

    const inv2 = await invoice(g.ws, g.user);
    await pay(inv2.token);
    const [row2] = await listGatewayPayments(db, g.ws, inv2.id);
    await recordPayment(db, g.ws, g.user, { documentId: inv2.id, amountMinor: 2360000n, paidOn: "2026-12-10", method: "cash", note: "" });
    const late = paidEvent(row2.linkId, 2360000);
    expect(await (await hit(g.hook, late, sign(late, g.secret))).json()).toMatchObject({ outcome: "needs_review" });
    expect(await listPayments(db, g.ws, inv2.id)).toHaveLength(1);
    expect((await listGatewayPayments(db, g.ws, inv2.id))[0].note).toContain("already settled");
  });

  it("webhook: still records after Pay now was switched off; cancelled/expired and other events are handled quietly", async () => {
    const g = await connected();
    const inv = await invoice(g.ws, g.user);
    await pay(inv.token);
    const [row] = await listGatewayPayments(db, g.ws, inv.id);
    await setGatewayEnabled(db, g.ws, false);
    const body = paidEvent(row.linkId, 2360000);
    expect(await (await hit(g.hook, body, sign(body, g.secret))).json()).toMatchObject({ outcome: "recorded" });

    const inv2 = await invoice(g.ws, g.user);
    await setGatewayEnabled(db, g.ws, true);
    await pay(inv2.token);
    const [r2] = await listGatewayPayments(db, g.ws, inv2.id);
    const exp = paidEvent(r2.linkId, 0, { event: "payment_link.expired" });
    expect(await (await hit(g.hook, exp, sign(exp, g.secret))).json()).toMatchObject({ outcome: "expired" });
    const other = JSON.stringify({ event: "order.paid", payload: {} });
    expect(await (await hit(g.hook, other, sign(other, g.secret))).json()).toMatchObject({ outcome: "ignored" });
  });

  it("disconnecting forgets the keys; the recorded payments stay", async () => {
    const g = await connected();
    const inv = await invoice(g.ws, g.user);
    await pay(inv.token);
    const [row] = await listGatewayPayments(db, g.ws, inv.id);
    const body = paidEvent(row.linkId, 2360000);
    await hit(g.hook, body, sign(body, g.secret));
    expect(await disconnectGateway(db, g.ws)).toBe(true);
    expect((await getGatewayStatus(db, g.ws)).connected).toBe(false);
    expect(await listPayments(db, g.ws, inv.id)).toHaveLength(1);
    expect((await hit(g.hook, body, sign(body, g.secret))).status).toBe(404);
  });

  it("the public page shows Pay now only for an unpaid rupee invoice on a connected, switched-on account", async () => {
    const g = await connected();
    const inv = await invoice(g.ws, g.user);
    const show = async (token: string) => (await loadPublicDocument((await findByToken(db, token))!)) as { payNow?: boolean } | null;
    expect((await show(inv.token))?.payNow).toBe(true);
    await setGatewayEnabled(db, g.ws, false);
    expect((await show(inv.token))?.payNow).toBeUndefined();
    await setGatewayEnabled(db, g.ws, true);
    const usd = await invoice(g.ws, g.user, { currency: "USD" });
    expect((await show(usd.token))?.payNow).toBeUndefined();
  });

  it("the export includes the status and attempts but never a key or secret", async () => {
    const g = await connected();
    const inv = await invoice(g.ws, g.user);
    await pay(inv.token);
    const data = await exportAccountData(db, g.ws, { id: g.user, name: "U", email: `${g.user}@example.com` } as never);
    const text = JSON.stringify(data, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
    expect(text).not.toContain(KEY_SECRET);
    expect(text).not.toContain(g.secret);
    expect(text).not.toContain(g.hook);
    expect(text).not.toMatch(/KeySecretEnc|webhookSecretEnc|key_secret/i);
    expect(data.onlinePayments).toMatchObject({ provider: "razorpay", mode: "test" });
    expect(data.gatewayPayments).toHaveLength(1);
  });

  it("is deleted with the workspace", async () => {
    const g = await connected();
    const inv = await invoice(g.ws, g.user);
    await pay(inv.token);
    await db.delete(schema.workspaces).where(eq(schema.workspaces.id, g.ws));
    expect(await db.select().from(schema.paymentGateways).where(eq(schema.paymentGateways.workspaceId, g.ws))).toHaveLength(0);
    expect(await db.select().from(schema.gatewayPayments).where(eq(schema.gatewayPayments.workspaceId, g.ws))).toHaveLength(0);
  });

  it("the pages: honest wording, no secret in the markup, never claims the money arrived", () => {
    const off = renderToStaticMarkup(createElement(GatewayForm, { status: { available: false, connected: false, enabled: false, autoReceipt: false, mode: null, keyHint: null, hookToken: null } }));
    expect(off).toContain("not switched on for this site yet");
    expect(off).not.toContain("Key Secret");
    const on = renderToStaticMarkup(createElement(GatewayForm, { status: { available: true, connected: true, enabled: true, autoReceipt: false, mode: "test", keyHint: "rzp_test_…1234", hookToken: "tok".repeat(10) } }));
    expect(on).toContain("straight to your Razorpay account");
    expect(on).toContain("test keys");
    expect(on).toContain('type="password"');
    expect(on).not.toContain(KEY_SECRET);
    const payNow = renderToStaticMarkup(createElement(PayNow, { token: "t", sellerName: "Studio Zero", balance: "₹23,600.00" }));
    expect(payNow).toContain("Pay ₹23,600.00 now");
    expect(payNow).toContain("directly to Studio Zero");
    expect(payNow).not.toMatch(/payment received|you have paid/i);
  });
});
