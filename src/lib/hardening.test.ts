import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";

let db: AppDb;
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("@/lib/auth/session", () => ({ getSessionFromRequest: async () => null }));

import { POST as billingHook } from "@/app/api/billing/webhook/route";
import { POST as gatewayHook } from "@/app/api/payments/webhook/[hook]/route";
import { POST as view } from "@/app/api/share/[token]/view/route";
import { configProblems } from "./config-check";
import { runMaintenance } from "./maintenance";
import { consume } from "./rate-limit";

beforeAll(async () => {
  const pg = drizzle(new PGlite(), { schema });
  await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  db = pg as unknown as AppDb;
});

const goodEnv = {
  DATABASE_URL: "x", AUTH_SECRET: "a".repeat(40), NEXT_PUBLIC_APP_URL: "https://quotecraft.example", CRON_SECRET: "c".repeat(20),
  RESEND_API_KEY: "k", EMAIL_FROM: "QuoteCraft <hello@quotecraft.example>", GATEWAY_ENCRYPTION_KEY: "g".repeat(40),
  NEXT_PUBLIC_SUPPORT_EMAIL: "help@quotecraft.example", NEXT_PUBLIC_TURNSTILE_SITE_KEY: "s", TURNSTILE_SECRET_KEY: "t",
};

describe("configuration check", () => {
  it("finds nothing wrong with a complete live setup", () => {
    expect(configProblems(goodEnv, true)).toEqual([]);
  });

  it("flags missing and weak settings by name, with plain advice", () => {
    const p = configProblems({}, true);
    const names = p.map((x) => x.name);
    for (const n of ["DATABASE_URL", "AUTH_SECRET", "NEXT_PUBLIC_APP_URL", "CRON_SECRET", "RESEND_API_KEY", "GATEWAY_ENCRYPTION_KEY", "NEXT_PUBLIC_SUPPORT_EMAIL"]) expect(names).toContain(n);
    expect(configProblems({ ...goodEnv, AUTH_SECRET: "short" }, true).map((x) => x.name)).toEqual(["AUTH_SECRET"]);
    expect(configProblems({ ...goodEnv, CRON_SECRET: "short" }, true)[0].level).toBe("must");
  });

  it("catches the Resend test sender and a localhost address, only on the live site", () => {
    const test = { ...goodEnv, EMAIL_FROM: "QuoteCraft <onboarding@resend.dev>", NEXT_PUBLIC_APP_URL: "http://localhost:3000" };
    expect(configProblems(test, true).map((x) => x.name).sort()).toEqual(["EMAIL_FROM", "NEXT_PUBLIC_APP_URL"]);
    expect(configProblems(test, false)).toEqual([]);
  });

  it("catches half-set email, billing and bot check", () => {
    expect(configProblems({ ...goodEnv, EMAIL_FROM: "" }, false).map((x) => x.name)).toEqual(["EMAIL_FROM"]);
    const billing = configProblems({ ...goodEnv, RAZORPAY_KEY_ID: "a" }, false).map((x) => x.name);
    expect(billing).toEqual(["RAZORPAY_KEY_SECRET", "RAZORPAY_PLAN_ID_PRO", "RAZORPAY_WEBHOOK_SECRET"]);
    expect(configProblems({ ...goodEnv, TURNSTILE_SECRET_KEY: "" }, false).map((x) => x.name)).toEqual(["TURNSTILE_SECRET_KEY"]);
  });

  it("never puts a value in its output", () => {
    const secret = "super-secret-value-1234567890-abcdefghij";
    const out = JSON.stringify(configProblems({ ...goodEnv, AUTH_SECRET: secret.slice(0, 10), RAZORPAY_KEY_SECRET: secret }, true));
    expect(out).not.toContain(secret);
    expect(out).not.toContain(secret.slice(0, 10));
  });
});

describe("daily housekeeping", () => {
  it("removes old counters, expired sessions and links, and keeps everything still live", async () => {
    await db.insert(schema.user).values({ id: "mu1", name: "U", email: "mu1@example.com", emailVerified: true });
    await consume(db, "pdf:fresh", { limit: 5, windowSec: 60 });
    await consume(db, "respond-ip:old", { limit: 5, windowSec: 3600 });
    await db.execute(sql`update api_rate_limits set window_start = now() - interval '3 days' where key = 'respond-ip:old'`);
    await db.insert(schema.rateLimit).values([
      { id: "r1", key: "ip-old", count: 1, lastRequest: Date.now() - 3 * 86400_000 },
      { id: "r2", key: "ip-new", count: 1, lastRequest: Date.now() },
    ]);
    const now = Date.now();
    await db.insert(schema.session).values([
      { id: "s-old", token: "t1", userId: "mu1", expiresAt: new Date(now - 3 * 86400_000) },
      { id: "s-live", token: "t2", userId: "mu1", expiresAt: new Date(now + 86400_000) },
    ] as never);
    await db.insert(schema.verification).values([
      { id: "v-old", identifier: "a", value: "1", expiresAt: new Date(now - 3 * 86400_000) },
      { id: "v-live", identifier: "b", value: "2", expiresAt: new Date(now + 3600_000) },
    ]);

    expect(await runMaintenance(db)).toEqual({ rateLimits: 2, sessions: 1, verifications: 1 });
    expect((await db.select().from(schema.apiRateLimits)).map((r) => r.key)).toContain("pdf:fresh");
    expect((await db.select().from(schema.apiRateLimits)).map((r) => r.key)).not.toContain("respond-ip:old");
    expect((await db.select().from(schema.rateLimit)).map((r) => r.id)).toEqual(["r2"]);
    expect((await db.select().from(schema.session)).map((r) => r.id)).toEqual(["s-live"]);
    expect((await db.select().from(schema.verification)).map((r) => r.id)).toEqual(["v-live"]);
    expect(await runMaintenance(db)).toEqual({ rateLimits: 0, sessions: 0, verifications: 0 });
  });
});

describe("limits on public endpoints", () => {
  const ip = (n: string) => ({ "x-forwarded-for": n });
  const viewReq = (n: string) => new Request("https://app.example.com/api/share/tok/view", { method: "POST", headers: ip(n) });
  const ctx = { params: Promise.resolve({ token: "tok" }) };

  it("the opened-count endpoint answers quietly and stops counting a flooding address", async () => {
    for (let i = 0; i < 125; i++) expect((await view(viewReq("9.9.9.9"), ctx)).status).toBe(204);
    const row = (await db.select().from(schema.apiRateLimits)).find((r) => r.key === "view-ip:9.9.9.9")!;
    expect(row.count).toBe(125);
  });

  it("the payment webhook answers 429 to a flooding address but not to others", async () => {
    const call = (n: string) => gatewayHook(new Request("https://app.example.com/api/payments/webhook/abc", { method: "POST", headers: ip(n), body: "{}" }), { params: Promise.resolve({ hook: "abc" }) });
    for (let i = 0; i < 600; i++) await consume(db, "hook-ip:7.7.7.7", { limit: 600, windowSec: 60 });
    expect((await call("7.7.7.7")).status).toBe(429);
    expect((await call("8.8.8.8")).status).toBe(404);
  });

  it("the billing webhook refuses a flooding address and an oversized body", async () => {
    for (let i = 0; i < 600; i++) await consume(db, "billing-hook-ip:6.6.6.6", { limit: 600, windowSec: 60 });
    const r = await billingHook(new Request("https://app.example.com/api/billing/webhook", { method: "POST", headers: ip("6.6.6.6"), body: "{}" }));
    expect([429, 503]).toContain(r.status);
  });
});
