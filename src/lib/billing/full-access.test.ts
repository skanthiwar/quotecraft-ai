import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import { planOf } from "./repo";
import { DEFAULT_TRIAL_DAYS, fullAccessEmails, hasFullAccess, trialDays, trialState } from "./trial";

let db: AppDb;
const long = new Date("2020-01-01T00:00:00Z");
const ws: Record<string, string> = {};

beforeAll(async () => {
  const pg = drizzle(new PGlite(), { schema });
  await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  db = pg as unknown as AppDb;
  for (const [k, email] of [["boss", "Boss@Example.com"], ["other", "other@example.com"]] as const) {
    await db.insert(schema.user).values({ id: k, name: k, email, emailVerified: true });
    const [w] = await db.insert(schema.workspaces).values({ name: k, ownerUserId: k, createdAt: long }).returning();
    ws[k] = w.id;
  }
});

describe("the trial is 30 days by default", () => {
  it("default, and the start-to-end arithmetic", () => {
    expect(DEFAULT_TRIAL_DAYS).toBe(30);
    expect(trialDays(undefined)).toBe(30);
    const at = (d: string) => new Date(`${d}T06:00:00Z`);
    expect(trialState({ signedUpAt: at("2026-12-01"), billingOn: true, subscribed: false, now: at("2026-12-01"), launchDate: null })).toMatchObject({ phase: "trial", daysLeft: 30, endsOn: "2026-12-31" });
    expect(trialState({ signedUpAt: at("2026-12-01"), billingOn: true, subscribed: false, now: at("2026-12-31"), launchDate: null })).toMatchObject({ phase: "expired" });
  });
});

describe("full access for the product owner's own account", () => {
  it("reads a comma list, case-blind, empty means nobody", () => {
    expect(fullAccessEmails(undefined)).toEqual([]);
    expect(fullAccessEmails(" A@x.com , ,b@x.com")).toEqual(["a@x.com", "b@x.com"]);
  });
  it("matches only the workspace whose owner has a listed address", async () => {
    expect(await hasFullAccess(db, ws.boss, "boss@example.com")).toBe(true);
    expect(await hasFullAccess(db, ws.other, "boss@example.com")).toBe(false);
    expect(await hasFullAccess(db, ws.boss, "")).toBe(false);
    expect(await hasFullAccess(db, "00000000-0000-0000-0000-000000000000", "boss@example.com")).toBe(false);
  });
  it("planOf: an old non-exempt workspace is on Free, the exempt one keeps the full allowance", async () => {
    vi.stubEnv("FULL_ACCESS_EMAILS", "boss@example.com");
    expect((await planOf(db, ws.other, true)).id).toBe("free");
    const p = await planOf(db, ws.boss, true);
    expect(p.limits.documentsPerMonth).toBeNull();
    vi.stubEnv("FULL_ACCESS_EMAILS", "");
    expect((await planOf(db, ws.boss, true)).id).toBe("free");
    vi.unstubAllEnvs();
  });
});
