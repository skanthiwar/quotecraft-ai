import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import { exportAccountData } from "@/lib/account/export";
import { runAi } from "@/lib/ai/service";
import { todayIst } from "@/lib/dates";
import { prepareDocument } from "@/lib/documents/prepare";
import { createDocument, getDocument, listDocuments, updateDocument } from "@/lib/documents/repo";
import { runTrialEndingNotices } from "@/lib/email/trial-ending";
import { createSchedule } from "@/lib/recurring/repo";
import { planOf } from "./repo";
import { trialState } from "./trial";

/**
 * The whole life of a trial, in the real database schema with a moved clock: sign up, use everything, get the
 * "ending soon" email once, run out, keep your data but not the paid allowance, come back later and find
 * everything as it was, then subscribe. Billing is switched on for these tests only.
 */
let db: AppDb;
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));

const DAY = 24 * 60 * 60 * 1000;
const sent: { to: string[]; subject: string; text: string }[] = [];
const realFetch = globalThis.fetch;
let n = 0;

beforeAll(async () => {
  const pg = drizzle(new PGlite(), { schema });
  await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  db = pg as unknown as AppDb;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function billingOn() {
  vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_abc");
  vi.stubEnv("RAZORPAY_KEY_SECRET", "secret-value");
  vi.stubEnv("RAZORPAY_PLAN_ID_PRO", "plan_ABCDEFGHIJKLMN");
  vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "whsec-value-1234");
}
function emailOn() {
  vi.stubEnv("RESEND_API_KEY", "re_test_key_123");
  vi.stubEnv("EMAIL_FROM", "QuoteCraft <noreply@mail.example.com>");
  sent.length = 0;
  vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url).startsWith("https://api.resend.com")) {
      sent.push(JSON.parse((init as { body: string }).body));
      return new Response("{}", { status: 200 });
    }
    return realFetch(url as never, init);
  });
}
/** A person who signed up `daysAgo` days ago (their workspace is made at sign-up). */
async function signedUp(daysAgo: number, name = "Pat") {
  n += 1;
  const id = `lc${n}`;
  const at = new Date(Date.now() - daysAgo * DAY);
  await db.insert(schema.user).values({ id, name, email: `${id}@example.com`, emailVerified: true, createdAt: at });
  const [w] = await db.insert(schema.workspaces).values({ name: `${name}'s business`, ownerUserId: id, createdAt: at }).returning();
  await db.insert(schema.workspaceMembers).values({ workspaceId: w.id, userId: id, role: "owner" });
  return { id, ws: w.id, email: `${id}@example.com` };
}
/** Moves this person's sign-up back in time, as if that many more days had passed. */
const ageBy = async (ws: string, owner: string, days: number) => {
  const at = new Date(Date.now() - days * DAY);
  await db.update(schema.workspaces).set({ createdAt: at }).where(eq(schema.workspaces.id, ws));
  await db.update(schema.user).set({ createdAt: at }).where(eq(schema.user.id, owner));
};
async function newDoc(ws: string, user: string, title: string, type: "quotation" | "invoice" = "quotation") {
  const p = prepareDocument({ type, clientName: "Client", title, notes: "", form: { currency: "INR", lines: [{ id: "a", description: "Work", quantity: "1", unitPrice: "1000" }], discountKind: "none", discountValue: "", taxKind: "none", gstRatePercent: "18" } });
  if (!p.ok) throw new Error("bad doc");
  return createDocument(db, ws, user, p.doc);
}
const stateAt = (createdDaysAgo: number) => trialState({ signedUpAt: new Date(Date.now() - createdDaysAgo * DAY), billingOn: true, subscribed: false });

describe("trial lifecycle (30 days)", () => {
  it("day 0 to day 29: everything is included; day 30 on: Free", async () => {
    billingOn();
    const u = await signedUp(0);
    expect((await planOf(db, u.ws)).id).toBe("trial");
    expect(stateAt(0)).toMatchObject({ phase: "trial", daysLeft: 30 });
    await ageBy(u.ws, u.id, 29);
    expect((await planOf(db, u.ws)).id).toBe("trial");
    expect(stateAt(29)).toMatchObject({ phase: "trial", daysLeft: 1, endingSoon: true });
    await ageBy(u.ws, u.id, 31);
    expect((await planOf(db, u.ws)).id).toBe("free");
    expect(stateAt(31)).toMatchObject({ phase: "expired" });
  });

  it("during the trial there is no monthly cap on documents", async () => {
    billingOn();
    const u = await signedUp(3);
    for (let i = 0; i < 13; i++) expect(await newDoc(u.ws, u.id, `T${i}`), `doc ${i}`).toMatchObject({ ok: true });
  });

  it("the ending-soon email goes out once, in the last 3 days, only to the owner's own address, and not before", async () => {
    billingOn();
    emailOn();
    await db.delete(schema.workspaces);
    const early = await signedUp(10);
    const soon = await signedUp(28);
    const gone = await signedUp(45);
    const res = await runTrialEndingNotices(db);
    expect(res).toMatchObject({ due: 1, sent: 1, failed: 0 });
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toEqual([soon.email]);
    expect(sent[0].text).toMatch(/days? left/);
    expect(sent[0].text).toContain("/settings/billing");
    expect(JSON.stringify(sent)).not.toContain(early.email);
    expect(JSON.stringify(sent)).not.toContain(gone.email);
    expect(await runTrialEndingNotices(db)).toMatchObject({ sent: 0 }); // the next day's run does not repeat it
    expect(sent).toHaveLength(1);
  });

  it("the job does nothing while billing is off (nobody can pay yet)", async () => {
    emailOn();
    await db.delete(schema.workspaces);
    await signedUp(28);
    expect(await runTrialEndingNotices(db)).toMatchObject({ skipped: "billing_off", sent: 0 });
    expect(sent).toHaveLength(0);
  });

  it("what the pop-up says stays yours is true: after the trial, existing documents can still be edited and shared", async () => {
    billingOn();
    const u = await signedUp(5);
    const made = await newDoc(u.ws, u.id, "Before", "invoice");
    if (!made.ok) throw new Error("create");
    await ageBy(u.ws, u.id, 40);
    expect((await planOf(db, u.ws)).id).toBe("free");
    const p = prepareDocument({ type: "invoice", clientName: "Client", title: "Edited after the trial", notes: "", form: { currency: "INR", lines: [{ id: "a", description: "Work", quantity: "2", unitPrice: "1000" }], discountKind: "none", discountValue: "", taxKind: "none", gstRatePercent: "18" } });
    if (!p.ok) throw new Error("bad doc");
    expect(await updateDocument(db, u.ws, made.id, p.doc)).toBe("ok");
    expect((await getDocument(db, u.ws, made.id, "invoice"))?.title).toBe("Edited after the trial");
  });

  it("after the trial: the data is all still there, but no new paid-level work", async () => {
    billingOn();
    const u = await signedUp(5);
    await db.insert(schema.clients).values({ workspaceId: u.ws, name: "Keeps Existing Client", email: "c@example.com" });
    const ids: string[] = [];
    for (let i = 0; i < 12; i++) {
      const r = await newDoc(u.ws, u.id, `Keep ${i}`);
      if (!r.ok) throw new Error("create");
      ids.push(r.id);
    }
    const snapshot = await Promise.all(ids.map((id) => getDocument(db, u.ws, id, "quotation")));
    expect(await listDocuments(db, u.ws, "quotation")).toHaveLength(12);

    await ageBy(u.ws, u.id, 33); // the trial is over, a few days ago
    expect((await planOf(db, u.ws)).id).toBe("free");

    // Nothing new beyond the Free allowance (10 a month; 12 were already made this month, so none).
    expect(await newDoc(u.ws, u.id, "After the trial")).toEqual({ ok: false, reason: "plan" });
    // AI drafts: Free allows 5 a month.
    const provider = { draft: async () => ({}) } as never;
    const task = async () => ({ inputTokens: 1, outputTokens: 1 });
    for (let i = 0; i < 5; i++) expect(await runAi({ db, provider, workspaceId: u.ws, today: todayIst() }, task)).toMatchObject({ ok: true });
    expect(await runAi({ db, provider, workspaceId: u.ws, today: todayIst() }, task)).toMatchObject({ ok: false, reason: "limit" });

    // Coming back with the same sign-in: every document is there, byte for byte, and can still be opened and edited.
    const after = await Promise.all(ids.map((id) => getDocument(db, u.ws, id, "quotation")));
    expect(await listDocuments(db, u.ws, "quotation")).toHaveLength(12);
    expect(after).toEqual(snapshot);
    expect(after.every((d) => d !== null)).toBe(true);
    expect((await db.select().from(schema.clients).where(eq(schema.clients.workspaceId, u.ws))).map((c) => c.name)).toEqual(["Keeps Existing Client"]);
    // The data export stays open.
    const exp = (await exportAccountData(db, u.ws, { id: u.id, name: "Pat", email: u.email } as never)) as unknown as { documents?: unknown[] };
    expect(JSON.stringify(exp)).toContain("Keep 11");
  });

  it("after the trial only one repeating invoice can run; more is refused and asks for Pro", async () => {
    billingOn();
    const u = await signedUp(40);
    const mk = async (t: string) => {
      const r = await newDoc(u.ws, u.id, t, "invoice");
      if (!r.ok) throw new Error("create");
      return r.id;
    };
    const input = { frequency: "monthly" as const, startDate: "2099-01-01", endDate: null, dueDays: 15 };
    expect(await createSchedule(db, u.ws, { sourceDocumentId: await mk("a"), ...input })).toMatchObject({ ok: true });
    expect(await createSchedule(db, u.ws, { sourceDocumentId: await mk("b"), ...input })).toMatchObject({ ok: false, reason: "limit" });
  });

  it("everyone in the workspace is on the same plan (an admin or member gets nothing extra)", async () => {
    billingOn();
    const u = await signedUp(40);
    await db.insert(schema.user).values({ id: `m${u.id}`, name: "Mem", email: `m${u.id}@example.com`, emailVerified: true });
    await db.insert(schema.workspaceMembers).values({ workspaceId: u.ws, userId: `m${u.id}`, role: "admin" });
    expect((await planOf(db, u.ws)).id).toBe("free");
  });

  it("subscribing brings the full allowance back at once, and a lapsed subscription returns to Free", async () => {
    billingOn();
    const u = await signedUp(40);
    expect((await planOf(db, u.ws)).limits.documentsPerMonth).toBe(10);
    await db.insert(schema.subscriptions).values({ workspaceId: u.ws, razorpaySubscriptionId: `sub_lc_${n}`, status: "active", currentPeriodEnd: new Date(Date.now() + 20 * DAY) });
    expect((await planOf(db, u.ws)).id).toBe("pro");
    await db.update(schema.subscriptions).set({ status: "cancelled", currentPeriodEnd: new Date(Date.now() - DAY) }).where(eq(schema.subscriptions.workspaceId, u.ws));
    expect((await planOf(db, u.ws)).id).toBe("free");
  });

  it("the product owner's exempt workspace never runs out, and gets no email", async () => {
    billingOn();
    emailOn();
    await db.delete(schema.workspaces);
    const boss = await signedUp(400, "Boss");
    await db.update(schema.user).set({ email: "boss@example.com" }).where(eq(schema.user.id, boss.id));
    vi.stubEnv("FULL_ACCESS_EMAILS", "boss@example.com");
    expect((await planOf(db, boss.ws)).limits.documentsPerMonth).toBeNull();
    await ageBy(boss.ws, boss.id, 28);
    await runTrialEndingNotices(db);
    expect(sent).toHaveLength(0);
  });
});
