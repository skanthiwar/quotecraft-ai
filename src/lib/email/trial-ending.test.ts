import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { exportAccountData } from "@/lib/account/export";
import { runTrialEndingNotices } from "./trial-ending";
import { trialEndingMessage } from "./trial-ending-email";

let db: AppDb;
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));

const realFetch = globalThis.fetch;
const fetchMock = vi.fn();
const TODAY = "2026-12-28";
const at = (iso: string) => new Date(`${iso}T09:00:00+05:30`);
const opts = { billingOn: true, today: TODAY, baseUrl: "https://app.example.com/", days: 14, launchDate: null as string | null };
const bodies = () => fetchMock.mock.calls.map((c) => JSON.parse((c[1] as { body: string }).body));

describe("trial ending email (real migrations, in-memory Postgres, stubbed Resend)", () => {
  let n = 0;
  async function owner(signedUp: string, o: { verified?: boolean } = {}) {
    n += 1;
    const id = `te${n}`;
    await db.insert(schema.user).values({ id, name: "Owner", email: `${id}@example.com`, emailVerified: o.verified ?? true, createdAt: at(signedUp) });
    const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: id, createdAt: at(signedUp) }).returning();
    return { id, workspaceId: w.id, email: `${id}@example.com` };
  }

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
  });
  beforeEach(async () => {
    await db.delete(schema.trialNotices);
    await db.delete(schema.subscriptions);
    // the daily run looks at every workspace, so start each test with none of the earlier ones
    await db.delete(schema.workspaces);
    process.env.RESEND_API_KEY = "re_test_key_123";
    process.env.EMAIL_FROM = "QuoteCraft <noreply@mail.example.com>";
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) => (String(url).startsWith("https://api.resend.com") ? fetchMock(String(url), init) : realFetch(url as never, init)));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("does nothing while billing is off or email is not set up", async () => {
    await owner("2026-12-17"); // 11 days in: 3 left
    expect(await runTrialEndingNotices(db, { ...opts, billingOn: false })).toMatchObject({ skipped: "billing_off", sent: 0 });
    delete process.env.RESEND_API_KEY;
    expect(await runTrialEndingNotices(db, opts)).toMatchObject({ skipped: "not_configured", sent: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("emails only owners in the last 3 days of the trial, to their own address", async () => {
    const early = await owner("2026-12-16"); // 12 days in: 2 left
    await owner("2026-12-10"); // 18 days in: trial already over
    await owner("2026-12-20"); // 8 days in: 6 left
    await owner("2026-12-28"); // brand new
    const edge = await owner("2026-12-17"); // 11 days in: 3 left
    const res = await runTrialEndingNotices(db, opts);
    expect(res).toMatchObject({ due: 2, sent: 2, failed: 0 });
    const sentTo = bodies().flatMap((b) => b.to).sort();
    expect(sentTo).toEqual([early.email, edge.email].sort());
    const b = bodies().find((x) => x.to[0] === early.email);
    expect(b.subject).toContain("ends on 30 Dec 2026");
    expect(b.text).toContain("https://app.example.com/settings/billing");
    expect(b.text).toContain("2 days left");
  });

  it("sends once only, even if the job runs again or overlaps", async () => {
    await owner("2026-12-17");
    const [a, b] = await Promise.all([runTrialEndingNotices(db, opts), runTrialEndingNotices(db, opts)]);
    expect(a.sent + b.sent).toBe(1);
    expect(await runTrialEndingNotices(db, { ...opts, today: "2026-12-29" })).toMatchObject({ sent: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await db.select().from(schema.trialNotices)).toHaveLength(1);
  });

  it("skips subscribers, unverified addresses and accounts with a paid-up subscription", async () => {
    const sub = await owner("2026-12-17");
    await db.insert(schema.subscriptions).values({ workspaceId: sub.workspaceId, razorpaySubscriptionId: "sub_te_1", status: "active" });
    await owner("2026-12-17", { verified: false });
    const lapsed = await owner("2026-12-17");
    await db.insert(schema.subscriptions).values({ workspaceId: lapsed.workspaceId, razorpaySubscriptionId: "sub_te_2", status: "created" }); // never paid: still counts as trial
    const res = await runTrialEndingNotices(db, opts);
    expect(res.sent).toBe(1);
    expect(bodies()[0].to).toEqual([lapsed.email]);
  });

  it("people in their last days are not crowded out by many finished or subscribed workspaces (per-run cap)", async () => {
    // 6 workspaces whose trial is long over and 4 subscribers, all of which can never get a notice, then 2 people near the end
    for (let i = 0; i < 6; i++) await owner(`2026-0${(i % 5) + 1}-10`);
    for (let i = 0; i < 4; i++) {
      const s = await owner("2026-11-20");
      await db.insert(schema.subscriptions).values({ workspaceId: s.workspaceId, razorpaySubscriptionId: `sub_cap_${i}`, status: "active" });
    }
    const a = await owner("2026-12-16");
    const b = await owner("2026-12-17");
    const res = await runTrialEndingNotices(db, { ...opts, limit: 3 }); // a cap far below the number of stale rows
    expect(res).toMatchObject({ due: 2, sent: 2 });
    expect(bodies().flatMap((x) => x.to).sort()).toEqual([a.email, b.email].sort());
  });

  it("with a launch date inside the window, old accounts are still found even with a small cap", async () => {
    const o = await owner("2026-01-01");
    for (let i = 0; i < 4; i++) await owner(`2026-02-0${i + 1}`);
    const res = await runTrialEndingNotices(db, { ...opts, launchDate: "2026-12-17", limit: 50 });
    expect(res.sent).toBe(5); // all five old accounts started their trial on the launch day
    expect(bodies().flatMap((x) => x.to)).toContain(o.email);
  });

  it("an old account gets its notice relative to the launch date, not its sign-up", async () => {
    const o = await owner("2026-01-01");
    expect(await runTrialEndingNotices(db, { ...opts, launchDate: "2026-12-28" })).toMatchObject({ sent: 0 });
    expect(await runTrialEndingNotices(db, { ...opts, launchDate: "2026-12-17" })).toMatchObject({ sent: 1 });
    expect(bodies()[0].to).toEqual([o.email]);
  });

  it("a failed send is not recorded as sent, so the next day retries", async () => {
    await owner("2026-12-17");
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ message: "nope" }), { status: 500 }));
    expect(await runTrialEndingNotices(db, opts)).toMatchObject({ sent: 0, failed: 1 });
    expect(await db.select().from(schema.trialNotices)).toHaveLength(0);
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    expect(await runTrialEndingNotices(db, { ...opts, today: "2026-12-29" })).toMatchObject({ sent: 1 });
  });

  it("is deleted with the workspace and included in the owner's data export", async () => {
    const o = await owner("2026-12-17");
    await runTrialEndingNotices(db, opts);
    const data = await exportAccountData(db, o.workspaceId, { id: o.id, name: "Owner", email: o.email } as never);
    expect(data.trialNotice).toEqual({ sentOn: TODAY, trialEndsOn: "2026-12-31" });
    await db.delete(schema.workspaces).where(eq(schema.workspaces.id, o.workspaceId));
    expect(await db.select().from(schema.trialNotices)).toHaveLength(0);
  });
});

describe("trial ending message", () => {
  const d = { daysLeft: 1, endsOnLabel: "31 Dec 2026", priceInr: 499, url: "https://app.example.com/settings/billing" };
  it("is plain, honest and says nothing is charged unless they choose to", () => {
    const m = trialEndingMessage(d);
    expect(m.subject).toBe("Your QuoteCraft AI free trial ends on 31 Dec 2026");
    expect(m.text).toContain("1 day left");
    expect(m.text).toContain("only charged if you choose to subscribe");
    expect(m.text).toContain("download all your data");
    expect(m.html).toContain('href="https://app.example.com/settings/billing"');
    expect(m.html).not.toMatch(/<script/i);
    expect(trialEndingMessage({ ...d, daysLeft: 3 }).text).toContain("3 days left");
  });
  it("lists what changes on Free and what stays yours, from the real plan limits", () => {
    const m = trialEndingMessage(d);
    expect(m.text).toContain("What changes:");
    expect(m.text).toContain("  - 10 new documents a month");
    expect(m.text).toContain("  - 5 AI drafts a month");
    expect(m.text).toContain("What stays yours either way:");
    expect(m.text).toContain("  - Your account, your sign-in and every document you have made");
    expect(m.html).toContain("<ul");
    expect(m.html).toContain("10 new documents a month");
    expect(m.html).not.toContain("undefined");
  });
  it("escapes the link", () => {
    expect(trialEndingMessage({ ...d, url: 'https://x.example/?a="b"&c=<d>' }).html).not.toContain('"b"');
  });
});
