import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { schema, type AppDb } from "@/db";
import type { EmailMessage } from "@/lib/email/send-email";
import { createAuth } from "./auth";

/**
 * These tests run the REAL migrations and the REAL Better Auth code against an
 * in-memory PostgreSQL (PGlite). Only the email sending is replaced, so we can
 * read the links that would have been emailed.
 */
let db: AppDb;
let auth: ReturnType<typeof createAuth>;
let outbox: EmailMessage[];

const PASSWORD = "correct horse battery";

function linkFrom(message: EmailMessage): string {
  const m = /https?:\/\/\S+/.exec(message.text);
  if (!m) throw new Error("No link in email");
  return m[0];
}
const tokenFrom = (url: string) => {
  const u = new URL(url);
  return u.searchParams.get("token") ?? u.pathname.split("/").pop()!;
};

beforeAll(async () => {
  const client = new PGlite();
  const pg = drizzle(client, { schema });
  await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  db = pg as unknown as AppDb;
});

beforeEach(() => {
  outbox = [];
  auth = createAuth({
    db,
    baseURL: "http://localhost:3000",
    secret: "test-secret-test-secret-test-secret-1234",
    sendEmail: async (m) => {
      outbox.push(m);
    },
    withNextCookies: false,
  });
});

let counter = 0;
const newEmail = () => `user${++counter}-${Date.now()}@example.com`;

async function signUp(email = newEmail(), name = "Asha Rao") {
  await auth.api.signUpEmail({ body: { name, email, password: PASSWORD } });
  return email;
}

describe("sign-up", () => {
  it("creates the user, a personal workspace, and sends a verification email", async () => {
    const email = await signUp(undefined, "Asha Rao");

    const [u] = await db.select().from(schema.user).where(eq(schema.user.email, email));
    expect(u.emailVerified).toBe(false);

    const members = await db.select().from(schema.workspaceMembers).where(eq(schema.workspaceMembers.userId, u.id));
    expect(members).toHaveLength(1);
    expect(members[0].role).toBe("owner");
    const [ws] = await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, members[0].workspaceId));
    expect(ws.name).toBe("Asha Rao's workspace");
    expect(ws.ownerUserId).toBe(u.id);
    // New accounts number their documents by financial year (existing accounts stay on calendar years).
    expect(ws.numberStyle).toBe("financial");

    expect(outbox).toHaveLength(1);
    expect(outbox[0].to).toBe(email);
    expect(outbox[0].subject).toMatch(/confirm your email/i);
  });

  it("never stores the password in plain text", async () => {
    const email = await signUp();
    const [u] = await db.select().from(schema.user).where(eq(schema.user.email, email));
    const [acct] = await db.select().from(schema.account).where(eq(schema.account.userId, u.id));
    expect(acct.password).toBeTruthy();
    expect(acct.password).not.toContain(PASSWORD);
  });

  it("rejects short passwords", async () => {
    await expect(
      auth.api.signUpEmail({ body: { name: "A", email: newEmail(), password: "short" } }),
    ).rejects.toThrow();
  });

  it("does not reveal existing emails, and creates no second account or workspace", async () => {
    const email = await signUp(undefined, "Original Owner");
    // Better Auth deliberately answers "success" here so the form cannot be
    // used to discover which emails are registered...
    await auth.api.signUpEmail({ body: { name: "Impostor", email, password: PASSWORD } });

    // ...but nothing was actually created or changed.
    const users = await db.select().from(schema.user).where(eq(schema.user.email, email));
    expect(users).toHaveLength(1);
    expect(users[0].name).toBe("Original Owner");
    const workspaces = await db
      .select()
      .from(schema.workspaces)
      .where(eq(schema.workspaces.ownerUserId, users[0].id));
    expect(workspaces).toHaveLength(1);
  });

  it("gives two users two separate workspaces", async () => {
    const a = await signUp();
    const b = await signUp();
    const rows = await db
      .select({ email: schema.user.email, workspaceId: schema.workspaceMembers.workspaceId })
      .from(schema.workspaceMembers)
      .innerJoin(schema.user, eq(schema.user.id, schema.workspaceMembers.userId));
    const wa = rows.find((r) => r.email === a)!.workspaceId;
    const wb = rows.find((r) => r.email === b)!.workspaceId;
    expect(wa).not.toBe(wb);
  });
});

describe("sign-in", () => {
  it("is blocked until the email is verified, then works after verification", async () => {
    const email = await signUp();

    await expect(auth.api.signInEmail({ body: { email, password: PASSWORD } })).rejects.toThrow();

    const token = tokenFrom(linkFrom(outbox[0]));
    await auth.api.verifyEmail({ query: { token } });

    const ok = await auth.api.signInEmail({ body: { email, password: PASSWORD } });
    expect(ok.user.email).toBe(email);
    expect(ok.user.emailVerified).toBe(true);
  });

  it("rejects a wrong password even after verification", async () => {
    const email = await signUp();
    await auth.api.verifyEmail({ query: { token: tokenFrom(linkFrom(outbox[0])) } });
    await expect(auth.api.signInEmail({ body: { email, password: "wrong password!!" } })).rejects.toThrow();
  });

  it("rejects an invalid verification token", async () => {
    await expect(auth.api.verifyEmail({ query: { token: "not-a-real-token" } })).rejects.toThrow();
  });
});

describe("password reset", () => {
  it("emails a link, accepts a new password once, and invalidates the old one", async () => {
    const email = await signUp();
    await auth.api.verifyEmail({ query: { token: tokenFrom(linkFrom(outbox[0])) } });
    outbox = [];

    await auth.api.requestPasswordReset({ body: { email, redirectTo: "http://localhost:3000/reset-password" } });
    expect(outbox).toHaveLength(1);
    expect(outbox[0].subject).toMatch(/reset/i);
    const token = tokenFrom(linkFrom(outbox[0]));

    const NEW = "a brand new passphrase";
    await auth.api.resetPassword({ body: { newPassword: NEW, token } });

    await expect(auth.api.signInEmail({ body: { email, password: PASSWORD } })).rejects.toThrow();
    const ok = await auth.api.signInEmail({ body: { email, password: NEW } });
    expect(ok.user.email).toBe(email);

    // The same link cannot be used twice.
    await expect(auth.api.resetPassword({ body: { newPassword: "yet another one 123", token } })).rejects.toThrow();
  });

  it("does not reveal whether an email is registered", async () => {
    outbox = [];
    await expect(
      auth.api.requestPasswordReset({ body: { email: "nobody@example.com", redirectTo: "http://localhost:3000/reset-password" } }),
    ).resolves.toBeTruthy();
    expect(outbox).toHaveLength(0);
  });
});
