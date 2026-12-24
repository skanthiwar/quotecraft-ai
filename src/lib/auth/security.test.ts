import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import { listAudit, recordAudit } from "@/lib/audit";
import type { EmailMessage } from "@/lib/email/send-email";
import { createAuth } from "./auth";
import { LOCKOUT, lockStatus } from "./lockout";

let db: AppDb;
let outbox: EmailMessage[] = [];
const PASSWORD = "correct horse battery";

const make = (extra: Partial<Parameters<typeof createAuth>[0]> = {}) =>
  createAuth({
    db,
    baseURL: "http://localhost:3000",
    secret: "test-secret-test-secret-test-secret-1234",
    sendEmail: async (m) => {
      outbox.push(m);
    },
    withNextCookies: false,
    ...extra,
  });

beforeAll(async () => {
  const pg = drizzle(new PGlite(), { schema });
  await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  db = pg as unknown as AppDb;
});

let n = 0;
async function verifiedUser(auth: ReturnType<typeof make>) {
  const email = `sec${++n}-${Date.now()}@example.com`;
  await auth.api.signUpEmail({ body: { name: "Asha Rao", email, password: PASSWORD } });
  await db.update(schema.user).set({ emailVerified: true }).where(eq(schema.user.email, email));
  return email;
}
const signIn = (auth: ReturnType<typeof make>, email: string, password: string) =>
  auth.api.signInEmail({ body: { email, password } }).then(
    () => "ok",
    (e: { body?: { code?: string } }) => e.body?.code ?? "error",
  );
const workspaceOf = async (email: string) => {
  const [u] = await db.select().from(schema.user).where(eq(schema.user.email, email));
  const [m] = await db.select().from(schema.workspaceMembers).where(eq(schema.workspaceMembers.userId, u.id));
  return { userId: u.id, workspaceId: m.workspaceId };
};

describe("account lockout", () => {
  it("pauses sign-in after 5 wrong passwords, even for the right password, and says so plainly", async () => {
    const auth = make();
    const email = await verifiedUser(auth);
    for (let i = 0; i < LOCKOUT.maxFailures; i++) expect(await signIn(auth, email, "wrong password!!")).toBe("INVALID_EMAIL_OR_PASSWORD");
    expect(await signIn(auth, email, PASSWORD)).toBe("ACCOUNT_TEMPORARILY_LOCKED");
    const status = await lockStatus(db, email);
    expect(status.locked).toBe(true);
  });

  it("returns a readable message with the wait time", async () => {
    const auth = make();
    const email = await verifiedUser(auth);
    for (let i = 0; i < LOCKOUT.maxFailures; i++) await signIn(auth, email, "nope nope nope");
    await expect(auth.api.signInEmail({ body: { email, password: PASSWORD } })).rejects.toMatchObject({
      status: "TOO_MANY_REQUESTS",
      body: { message: expect.stringMatching(/paused for about \d+ minutes?/) },
    });
  });

  it("does not affect other accounts", async () => {
    const auth = make();
    const a = await verifiedUser(auth);
    const b = await verifiedUser(auth);
    for (let i = 0; i < LOCKOUT.maxFailures; i++) await signIn(auth, a, "nope nope nope");
    expect(await signIn(auth, b, PASSWORD)).toBe("ok");
  });

  it("forgets earlier mistakes after a correct sign-in", async () => {
    const auth = make();
    const email = await verifiedUser(auth);
    for (let i = 0; i < LOCKOUT.maxFailures - 1; i++) await signIn(auth, email, "nope nope nope");
    expect(await signIn(auth, email, PASSWORD)).toBe("ok");
    for (let i = 0; i < LOCKOUT.maxFailures - 1; i++) expect(await signIn(auth, email, "nope nope nope")).toBe("INVALID_EMAIL_OR_PASSWORD");
    expect(await signIn(auth, email, PASSWORD)).toBe("ok"); // still not locked
  });

  it("treats an email with no account exactly the same (reveals nothing)", async () => {
    const auth = make();
    const ghost = `ghost-${Date.now()}@example.com`;
    for (let i = 0; i < LOCKOUT.maxFailures; i++) expect(await signIn(auth, ghost, "whatever it is")).toBe("INVALID_EMAIL_OR_PASSWORD");
    expect(await signIn(auth, ghost, "whatever it is")).toBe("ACCOUNT_TEMPORARILY_LOCKED");
  });

  it("is case-insensitive about the email address", async () => {
    const auth = make();
    const email = await verifiedUser(auth);
    for (let i = 0; i < LOCKOUT.maxFailures; i++) await signIn(auth, email.toUpperCase(), "nope nope nope");
    expect(await signIn(auth, email, PASSWORD)).toBe("ACCOUNT_TEMPORARILY_LOCKED");
  });

  it("is lifted by resetting the password by email", async () => {
    outbox = [];
    const auth = make();
    const email = await verifiedUser(auth);
    for (let i = 0; i < LOCKOUT.maxFailures; i++) await signIn(auth, email, "nope nope nope");
    expect(await signIn(auth, email, PASSWORD)).toBe("ACCOUNT_TEMPORARILY_LOCKED");

    await auth.api.requestPasswordReset({ body: { email, redirectTo: "/reset-password" } });
    const link = /https?:\/\/\S+/.exec(outbox.at(-1)!.text)![0];
    const u = new URL(link);
    const token = u.searchParams.get("token") ?? u.pathname.split("/").pop()!;
    await auth.api.resetPassword({ body: { newPassword: "a brand new password", token } });
    expect(await signIn(auth, email, "a brand new password")).toBe("ok");
  });
});

describe("activity log", () => {
  it("records sign-ins, wrong passwords, lockouts and password changes for the right workspace", async () => {
    outbox = [];
    const auth = make();
    const email = await verifiedUser(auth);
    const { workspaceId } = await workspaceOf(email);
    await signIn(auth, email, PASSWORD);
    for (let i = 0; i < LOCKOUT.maxFailures; i++) await signIn(auth, email, "nope nope nope");
    await auth.api.requestPasswordReset({ body: { email, redirectTo: "/reset-password" } });
    const link = /https?:\/\/\S+/.exec(outbox.at(-1)!.text)![0];
    const u = new URL(link);
    await auth.api.resetPassword({ body: { newPassword: "another new password", token: u.searchParams.get("token") ?? u.pathname.split("/").pop()! } });

    const actions = (await listAudit(db, workspaceId)).map((r) => r.action);
    expect(actions).toContain("auth.sign_in");
    expect(actions).toContain("auth.sign_in_failed");
    expect(actions).toContain("auth.locked");
    expect(actions).toContain("auth.password_reset_requested");
    expect(actions).toContain("auth.password_reset");
  });

  it("never mixes workspaces, lists newest first, and cuts long summaries", async () => {
    const auth = make();
    const a = await workspaceOf(await verifiedUser(auth));
    const b = await workspaceOf(await verifiedUser(auth));
    await recordAudit(db, { workspaceId: a.workspaceId, userId: a.userId, action: "document.create", summary: "first" });
    await new Promise((r) => setTimeout(r, 5));
    await recordAudit(db, { workspaceId: a.workspaceId, userId: a.userId, action: "document.update", summary: "x".repeat(1000) });
    const rows = await listAudit(db, a.workspaceId);
    expect(rows[0].action).toBe("document.update");
    expect(rows[0].summary.length).toBe(300);
    expect(rows.map((r) => r.summary)).toContain("first");
    expect(await listAudit(db, b.workspaceId)).toHaveLength(0);
  });

  it("a failed log write never breaks the caller", async () => {
    await expect(recordAudit(db, { workspaceId: "00000000-0000-4000-8000-000000000000", userId: null, action: "document.create", summary: "x" })).resolves.toBeUndefined();
  });
});

describe("CAPTCHA (Cloudflare Turnstile; the verification call is faked)", () => {
  afterEach(() => vi.unstubAllGlobals());
  const signUp = (auth: ReturnType<typeof make>, token?: string) =>
    auth.handler(
      new Request("http://localhost:3000/api/auth/sign-up/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000", ...(token ? { "x-captcha-response": token } : {}) },
        body: JSON.stringify({ name: "Asha", email: `cap${++n}-${Date.now()}@example.com`, password: PASSWORD }),
      }),
    );

  it("refuses sign-up without a token", async () => {
    const res = await signUp(make({ captchaSecretKey: "secret" }));
    expect(res.status).toBe(400);
  });

  it("accepts sign-up when Cloudflare says the token is good, and sends our secret to Cloudflare", async () => {
    const sent: { url: string; body: string }[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = input instanceof Request ? input : new Request(input, init);
      sent.push({ url: req.url, body: await req.clone().text() });
      return Response.json({ success: true });
    });
    const res = await signUp(make({ captchaSecretKey: "my-secret" }), "good-token");
    expect(res.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toContain("challenges.cloudflare.com");
    expect(sent[0].body).toContain("my-secret");
    expect(sent[0].body).toContain("good-token");
  });

  it("refuses sign-up when Cloudflare rejects the token", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: false, "error-codes": ["invalid-input-response"] })));
    const res = await signUp(make({ captchaSecretKey: "secret" }), "bad-token");
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  it("is switched off when no secret is configured (development and tests)", async () => {
    const res = await signUp(make());
    expect(res.status).toBe(200);
  });

  it("does not ask for a token on sign-in (lockout protects that instead)", async () => {
    const auth = make({ captchaSecretKey: "secret" });
    const res = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ email: "nobody@example.com", password: "wrong password here" }),
      }),
    );
    expect(res.status).not.toBe(400); // an ordinary "wrong password" answer, not a missing-captcha one
  });
});
