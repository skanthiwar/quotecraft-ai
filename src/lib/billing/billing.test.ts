import path from "node:path";
import { createHmac } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import { runAi } from "@/lib/ai/service";
import { todayIst } from "@/lib/dates";
import { prepareDocument } from "@/lib/documents/prepare";
import { createDocument } from "@/lib/documents/repo";
import { createSchedule } from "@/lib/recurring/repo";
import { planFor } from "./entitlement";
import { applyRazorpayState, claimEvent, documentsThisMonth, monthStart, planOf, startSubscriptionRecord } from "./repo";
import { createSubscription, verifyWebhookSignature } from "./razorpay";

let db: AppDb;
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));

const NOW = new Date("2026-06-15T10:00:00Z");
const future = new Date("2026-07-10T00:00:00Z");
const past = new Date("2026-06-01T00:00:00Z");

describe("entitlement", () => {
  it("everyone is on beta when billing is off", () => {
    expect(planFor(null, false)).toBe("beta");
    expect(planFor({ status: "halted", currentPeriodEnd: past }, false)).toBe("beta");
  });
  it("Free without a paid subscription, Pro while active or retrying", () => {
    expect(planFor(null, true, NOW)).toBe("free");
    for (const status of ["created", "authenticated"]) expect(planFor({ status, currentPeriodEnd: null }, true, NOW)).toBe("free");
    for (const status of ["active", "pending"]) expect(planFor({ status, currentPeriodEnd: future }, true, NOW)).toBe("pro");
  });
  it("cancelled or paused keep Pro only until the paid period ends; halted/expired/completed do not", () => {
    expect(planFor({ status: "cancelled", currentPeriodEnd: future }, true, NOW)).toBe("pro");
    expect(planFor({ status: "cancelled", currentPeriodEnd: past }, true, NOW)).toBe("free");
    expect(planFor({ status: "paused", currentPeriodEnd: future }, true, NOW)).toBe("pro");
    for (const status of ["halted", "expired", "completed"]) expect(planFor({ status, currentPeriodEnd: future }, true, NOW)).toBe("free");
  });
});

describe("webhook signature", () => {
  const body = '{"event":"subscription.activated"}';
  const sign = (b: string, secret: string) => createHmac("sha256", secret).update(b).digest("hex");
  it("accepts only the HMAC of the exact body under the secret", () => {
    expect(verifyWebhookSignature(body, sign(body, "s3cret-s3cret"), "s3cret-s3cret")).toBe(true);
    expect(verifyWebhookSignature(body + " ", sign(body, "s3cret-s3cret"), "s3cret-s3cret")).toBe(false);
    expect(verifyWebhookSignature(body, sign(body, "other"), "s3cret-s3cret")).toBe(false);
    expect(verifyWebhookSignature(body, null, "s3cret-s3cret")).toBe(false);
    expect(verifyWebhookSignature(body, "short", "s3cret-s3cret")).toBe(false);
  });
});

describe("razorpay client", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  const configure = () => {
    vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_abc");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "secret-value");
    vi.stubEnv("RAZORPAY_PLAN_ID_PRO", "plan_ABCDEFGHIJKLMN");
    vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "whsec-value-1234");
  };
  it("creates a monthly subscription with Basic auth and the workspace in notes", async () => {
    configure();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: "sub_1", status: "created", short_url: "https://rzp.io/i/x" })));
    vi.stubGlobal("fetch", fetchMock);
    const sub = await createSubscription("ws-1");
    expect(sub.short_url).toBe("https://rzp.io/i/x");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.razorpay.com/v1/subscriptions");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from("rzp_test_abc:secret-value").toString("base64")}`);
    expect(JSON.parse(init.body as string)).toMatchObject({ plan_id: "plan_ABCDEFGHIJKLMN", total_count: 120, notes: { workspace_id: "ws-1" } });
  });
  it("an API failure does not leak keys or the response body", async () => {
    configure();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("secret-value in body", { status: 400 })));
    await expect(createSubscription("ws-1")).rejects.toThrow(/failed with 400/);
    await expect(createSubscription("ws-1")).rejects.not.toThrow(/secret-value/);
  });
});

describe("billing in the database (real migrations, in-memory Postgres)", () => {
  const ws: string[] = [];
  const users: string[] = [];
  const today = todayIst();

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    for (let i = 0; i < 2; i++) {
      await db.insert(schema.user).values({ id: `bl${i}`, name: "U", email: `bl${i}@example.com`, emailVerified: true, createdAt: new Date("2020-01-01T00:00:00Z") }); // long past any trial
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: `bl${i}`, createdAt: new Date("2020-01-01T00:00:00Z") }).returning();
      ws.push(w.id);
      users.push(`bl${i}`);
    }
  });
  afterEach(() => vi.unstubAllEnvs());
  const billingOn = () => {
    vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_abc");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "secret-value");
    vi.stubEnv("RAZORPAY_PLAN_ID_PRO", "plan_ABCDEFGHIJKLMN");
    vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "whsec-value-1234");
  };
  const quote = () => {
    const p = prepareDocument({ type: "quotation", clientName: "A", title: "T", notes: "", form: { currency: "INR", lines: [{ id: "a", description: "x", quantity: "1", unitPrice: "100" }], discountKind: "none", discountValue: "", taxKind: "none", gstRatePercent: "18" } });
    if (!p.ok) throw new Error("bad");
    return p.doc;
  };

  it("month starts at midnight India time", () => {
    expect(monthStart("2026-06-15").toISOString()).toBe("2026-05-31T18:30:00.000Z");
  });

  it("with billing off everyone is beta: no monthly document cap", async () => {
    expect((await planOf(db, ws[0])).id).toBe("beta");
  });

  it("Free is capped at its monthly documents on the server; Pro is not", async () => {
    billingOn();
    expect((await planOf(db, ws[0])).id).toBe("free");
    for (let i = 0; i < 10; i++) expect(await createDocument(db, ws[0], users[0], quote())).toMatchObject({ ok: true });
    expect(await documentsThisMonth(db, ws[0], today)).toBe(10);
    expect(await createDocument(db, ws[0], users[0], quote())).toMatchObject({ ok: false, reason: "plan" });
    // another workspace is not affected
    expect(await createDocument(db, ws[1], users[1], quote())).toMatchObject({ ok: true });

    await startSubscriptionRecord(db, ws[0], "sub_pro_1");
    expect(await createDocument(db, ws[0], users[0], quote())).toMatchObject({ ok: false, reason: "plan" }); // created = not paid
    expect(await applyRazorpayState(db, { id: "sub_pro_1", status: "active", current_end: Math.floor(future.getTime() / 1000) })).toBe(true);
    expect((await planOf(db, ws[0])).id).toBe("pro");
    expect(await createDocument(db, ws[0], users[0], quote())).toMatchObject({ ok: true });
  });

  it("a brand-new account is on the free trial (Pro-level limits) while billing is on, then drops to Free", async () => {
    billingOn();
    await db.insert(schema.user).values({ id: "bl-new", name: "N", email: "bl-new@example.com", emailVerified: true });
    const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: "bl-new" }).returning();
    expect((await planOf(db, w.id)).id).toBe("trial");
    expect((await planOf(db, w.id)).limits.documentsPerMonth).toBeNull();
    for (let i = 0; i < 11; i++) expect(await createDocument(db, w.id, "bl-new", quote())).toMatchObject({ ok: true });
    const later = new Date(Date.now() + 90 * 86_400_000);
    expect((await planOf(db, w.id, true, later)).id).toBe("free");
    expect((await planOf(db, w.id, false)).id).toBe("beta");
  });

  it("an unknown subscription id changes nothing; the workspace comes only from our own record", async () => {
    expect(await applyRazorpayState(db, { id: "sub_unknown", status: "active", current_end: 4_102_444_800 })).toBe(false);
    expect((await planOf(db, ws[1], true)).id).toBe("free");
  });

  it("a late, older message cannot undo a newer state", async () => {
    await startSubscriptionRecord(db, ws[1], "sub_order_1");
    const t1 = new Date("2026-06-10T10:00:00Z");
    const t2 = new Date("2026-06-10T10:05:00Z");
    await applyRazorpayState(db, { id: "sub_order_1", status: "halted" }, t2);
    await applyRazorpayState(db, { id: "sub_order_1", status: "active", current_end: Math.floor(future.getTime() / 1000) }, t1);
    const rows = await db.select().from(schema.subscriptions);
    expect(rows.find((r) => r.workspaceId === ws[1])?.status).toBe("halted");
  });

  it("each webhook event id is handled once", async () => {
    expect(await claimEvent(db, "evt_1", "subscription.charged")).toBe(true);
    expect(await claimEvent(db, "evt_1", "subscription.charged")).toBe(false);
  });

  it("AI drafts follow the plan's allowance", async () => {
    billingOn();
    const provider = { draft: async () => ({}) } as never;
    const task = async () => ({ inputTokens: 1, outputTokens: 1 });
    const fresh = (await db.insert(schema.workspaces).values({ name: "W3", ownerUserId: users[0], createdAt: new Date("2020-01-01T00:00:00Z") }).returning())[0].id;
    for (let i = 0; i < 5; i++) expect(await runAi({ db, provider, workspaceId: fresh, today }, task)).toMatchObject({ ok: true });
    const r = await runAi({ db, provider, workspaceId: fresh, today }, task);
    expect(r).toMatchObject({ ok: false, reason: "limit" });
    expect(r.ok === false && r.message).toContain("Free plan");
  });

  it("repeating invoices follow the plan's allowance", async () => {
    billingOn();
    const fresh = (await db.insert(schema.workspaces).values({ name: "W4", ownerUserId: users[1], createdAt: new Date("2020-01-01T00:00:00Z") }).returning())[0].id;
    const mk = async () => {
      const p = prepareDocument({ type: "invoice", clientName: "A", title: "T", notes: "", form: { currency: "INR", lines: [{ id: "a", description: "x", quantity: "1", unitPrice: "100" }], discountKind: "none", discountValue: "", taxKind: "none", gstRatePercent: "18" } });
      if (!p.ok) throw new Error("bad");
      const r = await createDocument(db, fresh, users[1], p.doc);
      if (!r.ok) throw new Error("create");
      return r.id;
    };
    const a = await mk();
    const b = await mk();
    const input = { frequency: "monthly" as const, startDate: "2099-01-01", endDate: null, dueDays: 15 };
    expect(await createSchedule(db, fresh, { sourceDocumentId: a, ...input })).toMatchObject({ ok: true });
    expect(await createSchedule(db, fresh, { sourceDocumentId: b, ...input })).toMatchObject({ ok: false, reason: "limit" });
  });
});

describe("webhook route", () => {
  afterEach(() => vi.unstubAllEnvs());
  const secret = "whsec-value-1234";
  const send = async (body: object, opts: { sign?: boolean; id?: string } = {}) => {
    vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_abc");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "secret-value");
    vi.stubEnv("RAZORPAY_PLAN_ID_PRO", "plan_ABCDEFGHIJKLMN");
    vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", secret);
    const { POST } = await import("@/app/api/billing/webhook/route");
    const raw = JSON.stringify(body);
    const headers: Record<string, string> = { "x-razorpay-event-id": opts.id ?? "evt_route_1" };
    if (opts.sign !== false) headers["x-razorpay-signature"] = createHmac("sha256", secret).update(raw).digest("hex");
    return POST(new Request("http://localhost/api/billing/webhook", { method: "POST", body: raw, headers }));
  };

  it("rejects an unsigned or wrongly signed message and changes nothing", async () => {
    const [w] = await db.select().from(schema.workspaces).limit(1);
    await startSubscriptionRecord(db, w.id, "sub_route_1");
    const body = { event: "subscription.activated", payload: { subscription: { entity: { id: "sub_route_1", status: "active", current_end: 4_102_444_800 } } } };
    expect((await send(body, { sign: false })).status).toBe(401);
    const [row] = await db.select().from(schema.subscriptions).where(eqSub("sub_route_1"));
    expect(row.status).toBe("created");
  });

  it("applies a signed activation once; a repeat delivery is a no-op", async () => {
    const body = { event: "subscription.activated", created_at: 1_900_000_000, payload: { subscription: { entity: { id: "sub_route_1", status: "active", current_end: 4_102_444_800, notes: [] } } } };
    expect((await send(body, { id: "evt_route_ok" })).status).toBe(200);
    const [row] = await db.select().from(schema.subscriptions).where(eqSub("sub_route_1"));
    expect(row.status).toBe("active");
    const again = await (await send(body, { id: "evt_route_ok" })).json();
    expect(again).toMatchObject({ duplicate: true });
  });

  it("ignores events that are not about subscriptions", async () => {
    expect(await (await send({ event: "payment.captured", payload: {} }, { id: "evt_other" })).json()).toMatchObject({ ignored: true });
  });
});

import { eq } from "drizzle-orm";
const eqSub = (id: string) => eq(schema.subscriptions.razorpaySubscriptionId, id);
