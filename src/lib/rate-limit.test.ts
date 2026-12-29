import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import nextConfig, { securityHeaders } from "../../next.config";
import { schema, type AppDb } from "@/db";
import { createAuth } from "@/lib/auth/auth";
import { MAX_JSON_BYTES, readJson } from "./http";
import { consume } from "./rate-limit";

let db: AppDb;
beforeAll(async () => {
  const pg = drizzle(new PGlite(), { schema });
  await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  db = pg as unknown as AppDb;
});

describe("API rate limiter (real migrations, in-memory Postgres)", () => {
  const rule = { limit: 3, windowSec: 60 };

  it("allows up to the limit, then blocks with a wait time", async () => {
    for (let i = 0; i < 3; i++) expect((await consume(db, "pdf:a", rule)).allowed).toBe(true);
    const blocked = await consume(db, "pdf:a", rule);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);
    expect(blocked.retryAfterSec).toBeLessThanOrEqual(60);
  });

  it("counts each user and each bucket on their own", async () => {
    for (let i = 0; i < 4; i++) await consume(db, "pdf:b", rule);
    expect((await consume(db, "pdf:b", rule)).allowed).toBe(false);
    expect((await consume(db, "pdf:c", rule)).allowed).toBe(true); // another user
    expect((await consume(db, "write:b", rule)).allowed).toBe(true); // another bucket
  });

  it("starts a fresh window once the old one has passed", async () => {
    const quick = { limit: 1, windowSec: 1 };
    expect((await consume(db, "pdf:d", quick)).allowed).toBe(true);
    expect((await consume(db, "pdf:d", quick)).allowed).toBe(false);
    await new Promise((r) => setTimeout(r, 1200));
    expect((await consume(db, "pdf:d", quick)).allowed).toBe(true);
  });

  it("cannot be beaten by simultaneous requests", async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => consume(db, "pdf:e", rule)));
    expect(results.filter((r) => r.allowed)).toHaveLength(3);
  });
});

describe("sign-in rate limit (real Better Auth, counted in the database)", () => {
  it("blocks rapid repeated sign-in attempts from one address, and only that address", async () => {
    const auth = createAuth({
      db,
      baseURL: "http://localhost:3000",
      secret: "test-secret-test-secret-test-secret-1234",
      sendEmail: async () => {},
      withNextCookies: false,
      rateLimit: true,
    });
    const attempt = (ip: string) =>
      auth.handler(
        new Request("http://localhost:3000/api/auth/sign-in/email", {
          method: "POST",
          headers: { "content-type": "application/json", origin: "http://localhost:3000", "x-forwarded-for": ip },
          body: JSON.stringify({ email: "nobody@example.com", password: "wrong password here" }),
        }),
      );
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) statuses.push((await attempt("203.0.113.7")).status);
    expect(statuses.slice(0, 3).every((s) => s !== 429)).toBe(true); // normal "wrong password" answers
    expect(statuses.slice(3)).toEqual([429, 429]);
    expect((await attempt("203.0.113.8")).status).not.toBe(429); // a different person is unaffected
    const rows = await db.select().from(schema.rateLimit);
    expect(rows.length).toBeGreaterThan(0); // proves the counters live in OUR table
  });
});

describe("request body limit", () => {
  const req = (body: string, headers: Record<string, string> = {}) =>
    new Request("http://x.test/", { method: "POST", body, headers });

  it("reads normal JSON", async () => {
    expect(await readJson(req('{"a":1}'))).toEqual({ a: 1 });
  });
  it("refuses a body that declares itself too large, without reading it", async () => {
    await expect(readJson(req("{}", { "content-length": String(MAX_JSON_BYTES + 1) }))).rejects.toThrow(/too large/);
  });
  it("refuses a body that is too large even if it did not say so", async () => {
    await expect(readJson(req(JSON.stringify({ x: "a".repeat(MAX_JSON_BYTES) })))).rejects.toThrow(/too large/);
  });
  it("refuses invalid JSON", async () => {
    await expect(readJson(req("{nope"))).rejects.toThrow();
  });
});

describe("security headers", () => {
  it("are sent on every route", async () => {
    const rules = await nextConfig.headers!();
    // every route gets the security headers; the only other rule is the no-cache one for the service worker file
    expect(rules[0]).toEqual({ source: "/:path*", headers: securityHeaders });
    expect(rules.map((r) => r.source)).toEqual(["/:path*", "/sw.js"]);
    const names = securityHeaders.map((h) => h.key);
    for (const n of ["X-Content-Type-Options", "X-Frame-Options", "Strict-Transport-Security", "Content-Security-Policy", "Referrer-Policy", "Permissions-Policy"]) {
      expect(names).toContain(n);
    }
  });
  it("forbid framing and other sites' scripts, and never allow eval in production", () => {
    const csp = securityHeaders.find((h) => h.key === "Content-Security-Policy")!.value;
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toMatch(/script-src 'self'/);
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).not.toMatch(/script-src[^;]*https?:/); // no other website may run scripts
  });
});
