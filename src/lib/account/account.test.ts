import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import { schema, type AppDb } from "@/db";
import { createAuth } from "@/lib/auth/auth";
import { exportAccountData, EXPORT_FORMAT } from "./export";

let db: AppDb;
let auth: ReturnType<typeof createAuth>;
const PASSWORD = "correct horse battery";

beforeAll(async () => {
  const pg = drizzle(new PGlite(), { schema });
  await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  db = pg as unknown as AppDb;
  auth = createAuth({ db, baseURL: "http://localhost:3000", secret: "test-secret-test-secret-test-secret-1234", sendEmail: async () => {}, withNextCookies: false });
});

let n = 0;
/** A verified user with a workspace holding one of everything. Returns what the tests need to check. */
async function userWithData(name: string) {
  const email = `acct${++n}-${Date.now()}@example.com`;
  await auth.api.signUpEmail({ body: { name, email, password: PASSWORD } });
  await db.update(schema.user).set({ emailVerified: true }).where(eq(schema.user.email, email));
  const [u] = await db.select().from(schema.user).where(eq(schema.user.email, email));
  const [m] = await db.select().from(schema.workspaceMembers).where(eq(schema.workspaceMembers.userId, u.id));
  const ws = m.workspaceId;
  await db.insert(schema.businessProfiles).values({ workspaceId: ws, businessName: `${name} Studio`, gstin: "27AAPFU0939F1ZV", logoData: Buffer.from([1, 2, 3]), logoMime: "image/png" });
  const [client] = await db.insert(schema.clients).values({ workspaceId: ws, name: `${name}'s client`, email: "c@example.com" }).returning();
  await db.insert(schema.documents).values({
    workspaceId: ws, type: "quotation", number: "QT-2026-0001", title: "Site", clientName: client.name, clientId: client.id, currency: "INR",
    totalMinor: 14_750_000n, content: { form: { lines: [{ id: "a", description: "Design", quantity: "1", unitPrice: "45000", hsn: "998314" }] } }, createdByUserId: u.id,
  });
  const [doc] = await db.select().from(schema.documents).where(eq(schema.documents.workspaceId, ws));
  await db.insert(schema.payments).values({ workspaceId: ws, documentId: doc.id, receiptNumber: "RCT-2026-0001", amountMinor: 5_000_000n, paidOn: "2026-12-01", method: "upi", createdByUserId: u.id });
  await db.insert(schema.templates).values({ workspaceId: ws, type: "proposal", name: "My template", content: { title: "x", sections: [] }, createdByUserId: u.id });
  await db.insert(schema.auditLog).values({ workspaceId: ws, userId: u.id, action: "auth.sign_in", summary: "Signed in" });
  return { email, userId: u.id, ws };
}

async function signedInHeaders(email: string) {
  const r = await auth.api.signInEmail({ body: { email, password: PASSWORD }, returnHeaders: true });
  return new Headers({ cookie: (r.headers.get("set-cookie") ?? "").split(";")[0] });
}

const deleteAccount = (headers: Headers, password?: string) =>
  auth.api.deleteUser({ headers, body: password === undefined ? {} : { password } }).then(
    () => "deleted",
    (e: { body?: { code?: string } }) => e.body?.code ?? "error",
  );

const rowsFor = async (ws: string, userId: string) => ({
  user: (await db.select().from(schema.user).where(eq(schema.user.id, userId))).length,
  workspace: (await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, ws))).length,
  profile: (await db.select().from(schema.businessProfiles).where(eq(schema.businessProfiles.workspaceId, ws))).length,
  clients: (await db.select().from(schema.clients).where(eq(schema.clients.workspaceId, ws))).length,
  documents: (await db.select().from(schema.documents).where(eq(schema.documents.workspaceId, ws))).length,
  templates: (await db.select().from(schema.templates).where(eq(schema.templates.workspaceId, ws))).length,
  audit: (await db.select().from(schema.auditLog).where(eq(schema.auditLog.workspaceId, ws))).length,
  sessions: (await db.select().from(schema.session).where(eq(schema.session.userId, userId))).length,
  accounts: (await db.select().from(schema.account).where(eq(schema.account.userId, userId))).length,
});

describe("data export", () => {
  it("contains the account's own data, with money as exact strings and the logo included", async () => {
    const a = await userWithData("Asha");
    const data = await exportAccountData(db, a.ws, a.userId);
    expect(data.format).toBe(EXPORT_FORMAT);
    expect(data.account).toMatchObject({ name: "Asha", email: a.email });
    expect(data.businessProfile).toMatchObject({ businessName: "Asha Studio", gstin: "27AAPFU0939F1ZV", logo: { mime: "image/png", base64: "AQID" } });
    expect(data.clients).toHaveLength(1);
    expect(data.documents[0]).toMatchObject({ number: "QT-2026-0001", totalMinor: "14750000", status: "draft" });
    expect(JSON.stringify(data.documents[0].content)).toContain("998314");
    expect(data.templates).toHaveLength(1);
    expect(data.payments).toEqual([expect.objectContaining({ receiptNumber: "RCT-2026-0001", amountMinor: "5000000", method: "upi" })]);
    expect(data.activity).toHaveLength(1);
  });

  it("never includes secrets, internal ids of the workspace, or another account's data", async () => {
    const a = await userWithData("Asha");
    const b = await userWithData("Bharat");
    await auth.api.signInEmail({ body: { email: a.email, password: PASSWORD } }); // makes a session row with a token
    const json = JSON.stringify(await exportAccountData(db, a.ws, a.userId));
    expect(json).not.toMatch(/scrypt|"password"|token|passwordHash|workspaceId|createdByUserId/i);
    expect(json).not.toContain(b.email);
    expect(json).not.toContain("Bharat");
  });
});

describe("account deletion", () => {
  it("needs the password: a signed-in browser alone cannot delete the account", async () => {
    const a = await userWithData("Asha");
    const headers = await signedInHeaders(a.email);
    expect(await deleteAccount(headers)).toBe("PASSWORD_REQUIRED");
    expect(await deleteAccount(headers, "")).toBe("PASSWORD_REQUIRED");
    expect((await rowsFor(a.ws, a.userId)).user).toBe(1);
  });

  it("a wrong password deletes nothing", async () => {
    const a = await userWithData("Asha");
    const headers = await signedInHeaders(a.email);
    expect(await deleteAccount(headers, "not my password!!")).toBe("INVALID_PASSWORD");
    const rows = await rowsFor(a.ws, a.userId);
    expect(rows).toMatchObject({ user: 1, workspace: 1, profile: 1, clients: 1, documents: 1, templates: 1 });
    expect(rows.audit).toBeGreaterThanOrEqual(1); // signing in adds a row of its own
  });

  it("with the right password removes the account and everything in its workspace, and only that", async () => {
    const a = await userWithData("Asha");
    const b = await userWithData("Bharat");
    const headers = await signedInHeaders(a.email);
    expect(await deleteAccount(headers, PASSWORD)).toBe("deleted");

    expect(await rowsFor(a.ws, a.userId)).toEqual({ user: 0, workspace: 0, profile: 0, clients: 0, documents: 0, templates: 0, audit: 0, sessions: 0, accounts: 0 });
    expect((await db.select().from(schema.payments).where(eq(schema.payments.workspaceId, a.ws))).length).toBe(0);
    // The other user is untouched.
    expect(await rowsFor(b.ws, b.userId)).toMatchObject({ user: 1, workspace: 1, profile: 1, clients: 1, documents: 1, templates: 1, audit: 1, accounts: 1 });
    // And the deleted account can no longer sign in.
    await expect(auth.api.signInEmail({ body: { email: a.email, password: PASSWORD } })).rejects.toThrow();
    // The old session cookie no longer works.
    expect(await auth.api.getSession({ headers })).toBeNull();
  });

  it("lets the same email register again afterwards, as a brand new empty account", async () => {
    const a = await userWithData("Asha");
    const headers = await signedInHeaders(a.email);
    await deleteAccount(headers, PASSWORD);
    await auth.api.signUpEmail({ body: { name: "Asha Again", email: a.email, password: PASSWORD } });
    const [u] = await db.select().from(schema.user).where(eq(schema.user.email, a.email));
    expect(u.id).not.toBe(a.userId);
    const [m] = await db.select().from(schema.workspaceMembers).where(eq(schema.workspaceMembers.userId, u.id));
    expect((await db.select().from(schema.documents).where(eq(schema.documents.workspaceId, m.workspaceId))).length).toBe(0);
  });
});

describe("data export with payment notices and a signature", () => {
  it("is valid JSON (amounts as exact text) and carries the signature, not raw bytes", async () => {
    const a = await userWithData("Asha");
    const [doc] = await db.select().from(schema.documents).where(eq(schema.documents.workspaceId, a.ws));
    await db.insert(schema.paymentClaims).values({ workspaceId: a.ws, documentId: doc.id, payerName: "Client", amountMinor: 1_234_500n, currency: "INR", paidOn: "2026-12-01", reference: "UTR1" });
    await db.update(schema.businessProfiles).set({ signatureData: Buffer.from([4, 5, 6]), signatureMime: "image/png" }).where(eq(schema.businessProfiles.workspaceId, a.ws));
    const data = await exportAccountData(db, a.ws, a.userId);
    const json = JSON.stringify(data); // would throw on a BigInt
    expect(json).toContain('"amountMinor":"1234500"');
    expect(data.businessProfile).toMatchObject({ signature: { mime: "image/png", base64: "BAUG" } });
    expect(json).not.toContain("signatureData");
  });
});
