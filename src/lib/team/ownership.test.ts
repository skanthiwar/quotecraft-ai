import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import type { WorkspaceRole } from "@/db/schema/workspace";

let db: AppDb;
let sess: { workspaceId: string; role: WorkspaceRole; id: string; name: string; email: string } | null = null;
let mailMode: "ok" | "fail" = "ok";
const sent: { to: string; subject: string }[] = [];
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));
vi.mock("@/lib/auth/session", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth/session")>()),
  getSessionFromRequest: async () => (sess ? { user: { id: sess.id, name: sess.name, email: sess.email }, workspaceId: sess.workspaceId, role: sess.role } : null),
  unauthorized: () => Response.json({ error: "Your session has ended." }, { status: 401 }),
}));
vi.mock("@/lib/email/send-email", () => ({
  sendEmail: async (m: { to: string; subject: string }) => {
    if (mailMode === "fail") throw new Error("Resend refused");
    sent.push({ to: m.to, subject: m.subject });
  },
}));

import { DELETE as cancelRoute, POST as offerRoute } from "@/app/api/team/ownership/route";
import { POST as respondRoute } from "@/app/api/team/ownership/respond/route";
import { TeamPanel } from "@/components/settings/team-panel";
import { exportAccountData } from "@/lib/account/export";
import { can } from "@/lib/auth/permissions";
import { trialState, workspaceStartedAt } from "@/lib/billing/trial";
import { ownershipOfferEmail } from "@/lib/email/templates";
import { OFFER_DAYS, cancelOffer, getOpenOffer, handoverBlock, hasOpenOfferFrom, offerOwnership, respondToOffer, subscriptionBlockMessage } from "./ownership";
import { changeRole, createInvite, hasOtherMembers, leaveWorkspace, removeMember } from "./repo";

const DAY = 24 * 60 * 60 * 1000;
const names = { O: "Olivia Owner", A: "Adam Admin", M: "Maya Member", C: "Chris Accountant", X: "Xavier Outsider", P: "Pat Other" } as const;
type K = keyof typeof names;
const uid = (k: K) => `ho_${k}`;
const WS: Record<string, string> = {};

async function addUser(k: K) {
  await db.insert(schema.user).values({ id: uid(k), name: names[k], email: `${k.toLowerCase()}@example.com`, emailVerified: true });
}
async function addWorkspace(key: string, name: string, owner: K, members: [K, WorkspaceRole][]) {
  const [w] = await db.insert(schema.workspaces).values({ name, ownerUserId: uid(owner) }).returning();
  WS[key] = w.id;
  await db.insert(schema.workspaceMembers).values({ workspaceId: w.id, userId: uid(owner), role: "owner" });
  for (const [k, role] of members) await db.insert(schema.workspaceMembers).values({ workspaceId: w.id, userId: uid(k), role });
  return w.id;
}
const roleOf = async (ws: string, k: K) => (await db.select({ r: schema.workspaceMembers.role }).from(schema.workspaceMembers).where(and(eq(schema.workspaceMembers.workspaceId, ws), eq(schema.workspaceMembers.userId, uid(k)))))[0]?.r ?? null;
const ownerCol = async (ws: string) => (await db.select({ o: schema.workspaces.ownerUserId }).from(schema.workspaces).where(eq(schema.workspaces.id, ws)))[0].o;
const owners = async (ws: string) => (await db.select({ u: schema.workspaceMembers.userId }).from(schema.workspaceMembers).where(and(eq(schema.workspaceMembers.workspaceId, ws), eq(schema.workspaceMembers.role, "owner")))).map((r) => r.u);
const offers = async (ws: string) => db.select().from(schema.ownershipTransfers).where(eq(schema.ownershipTransfers.workspaceId, ws));
const NAME = "Olivia's Studio";

/** A fresh workspace for each test, so tests cannot affect each other. */
let n = 0;
async function fresh(): Promise<string> {
  n++;
  const key = `w${n}`;
  const id = await addWorkspace(key, NAME, "O", [["A", "admin"], ["M", "member"], ["C", "accountant"]]);
  await db.insert(schema.paymentGateways).values({ workspaceId: id, userId: uid("O"), keyId: "rzp_test_x", keySecretEnc: "enc", webhookSecretEnc: "enc", hookToken: `hook${n}`, mode: "test" });
  await db.insert(schema.ownerDigests).values({ workspaceId: id, userId: uid("O"), enabled: true, baseUrl: "https://x.example.com" });
  return id;
}
const offer = (ws: string, to: K, over: { confirmName?: string; actor?: K; now?: Date } = {}) =>
  offerOwnership(db, ws, { userId: uid(over.actor ?? "O") }, { toUserId: uid(to), confirmName: over.confirmName ?? NAME }, over.now);

beforeAll(async () => {
  db = drizzle(new PGlite(), { schema }) as unknown as AppDb;
  await migrate(db as never, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  for (const k of Object.keys(names) as K[]) await addUser(k);
});

describe("making an offer", () => {
  it("only the owner can, and nothing changes in ownership", async () => {
    const ws = await fresh();
    for (const actor of ["A", "M", "C"] as K[]) expect(await offer(ws, "M", { actor })).toEqual({ ok: false, reason: "forbidden" });
    expect(await offer(ws, "M", { actor: "X" })).toEqual({ ok: false, reason: "forbidden" }); // not even in the workspace
    expect(await offers(ws)).toHaveLength(0);
    const r = await offer(ws, "A");
    expect(r).toMatchObject({ ok: true, toName: names.A, workspaceName: NAME });
    expect(await ownerCol(ws)).toBe(uid("O"));
    expect(await owners(ws)).toEqual([uid("O")]);
    expect(await roleOf(ws, "A")).toBe("admin");
  });

  it("refuses yourself, a stranger, someone in another workspace, and a wrong or missing name", async () => {
    const ws = await fresh();
    expect(await offer(ws, "O")).toEqual({ ok: false, reason: "self" });
    expect(await offer(ws, "X")).toEqual({ ok: false, reason: "not_member" });
    await addWorkspace(`other${n}`, "Pat's", "P", []);
    expect(await offer(ws, "P")).toEqual({ ok: false, reason: "not_member" });
    expect(await offer(ws, "A", { confirmName: "" })).toEqual({ ok: false, reason: "name" });
    expect(await offer(ws, "A", { confirmName: "olivia's studio" })).toEqual({ ok: false, reason: "name" }); // exact, not case-blind
    expect(await offer(ws, "A", { confirmName: `  ${NAME}  ` })).toMatchObject({ ok: true }); // surrounding spaces do not matter
  });

  it("works for any member, including an accountant", async () => {
    const ws = await fresh();
    expect(await offer(ws, "C")).toMatchObject({ ok: true });
  });

  it("allows one open offer at a time", async () => {
    const ws = await fresh();
    expect(await offer(ws, "A")).toMatchObject({ ok: true });
    expect(await offer(ws, "M")).toEqual({ ok: false, reason: "exists" });
    expect(await offer(ws, "A")).toEqual({ ok: false, reason: "exists" });
    expect((await offers(ws)).filter((o) => o.status === "pending")).toHaveLength(1);
    // Two at the same moment: exactly one wins.
    const ws2 = await fresh();
    const both = await Promise.all([offer(ws2, "A"), offer(ws2, "M")]);
    expect(both.filter((b) => b.ok)).toHaveLength(1);
    expect((await offers(ws2)).filter((o) => o.status === "pending")).toHaveLength(1);
  });

  it("an expired offer, or one whose person left, no longer blocks a new one", async () => {
    const ws = await fresh();
    const past = new Date(Date.now() - (OFFER_DAYS + 1) * DAY);
    await offer(ws, "A", { now: past });
    expect(await getOpenOffer(db, ws)).toBeNull();
    expect(await offer(ws, "M")).toMatchObject({ ok: true });
    expect((await offers(ws)).map((o) => o.status).sort()).toEqual(["cancelled", "pending"]);
    // The person it was offered to is removed: the offer is void and a new one may be made.
    const ws2 = await fresh();
    await offer(ws2, "A");
    await removeMember(db, ws2, { userId: uid("O"), role: "owner" }, uid("A"));
    expect(await getOpenOffer(db, ws2)).toBeNull();
    expect(await offer(ws2, "M")).toMatchObject({ ok: true });
  });

  it("is refused while a paid subscription is being charged, but not when it is only running out its paid period", async () => {
    const ws = await fresh();
    const set = async (status: string, end: Date | null = null) => {
      await db.delete(schema.subscriptions).where(eq(schema.subscriptions.workspaceId, ws));
      await db.insert(schema.subscriptions).values({ workspaceId: ws, razorpaySubscriptionId: `sub_${Math.random()}`, status, currentPeriodEnd: end });
    };
    for (const status of ["active", "authenticated", "pending"]) {
      await set(status);
      expect(await offer(ws, "A"), status).toEqual({ ok: false, reason: "subscription" });
      expect(await handoverBlock(db, ws), status).toBe(subscriptionBlockMessage);
    }
    for (const status of ["cancelled", "created", "expired", "completed", "halted"]) {
      await set(status, new Date(Date.now() + 10 * DAY));
      expect(await handoverBlock(db, ws), status).toBeNull();
    }
    expect(await offer(ws, "A")).toMatchObject({ ok: true });
  });
});

describe("withdrawing and declining", () => {
  it("only the owner can withdraw; the offer then cannot be accepted; a new one can be made", async () => {
    const ws = await fresh();
    await offer(ws, "A");
    expect(await cancelOffer(db, ws, { userId: uid("A") })).toBe("forbidden");
    expect(await cancelOffer(db, ws, { userId: uid("O") })).toBe("ok");
    expect(await cancelOffer(db, ws, { userId: uid("O") })).toBe("none");
    expect(await respondToOffer(db, ws, uid("A"), "accept")).toEqual({ ok: false, reason: "invalid" });
    expect(await ownerCol(ws)).toBe(uid("O"));
    expect(await offer(ws, "M")).toMatchObject({ ok: true });
  });
  it("declining changes nothing and lets the owner offer again", async () => {
    const ws = await fresh();
    await offer(ws, "A");
    expect(await respondToOffer(db, ws, uid("A"), "decline")).toMatchObject({ ok: true, decision: "decline", fromName: names.O, toName: names.A });
    expect(await ownerCol(ws)).toBe(uid("O"));
    expect(await roleOf(ws, "A")).toBe("admin");
    expect((await offers(ws))[0].status).toBe("declined");
    expect(await getOpenOffer(db, ws)).toBeNull();
    expect(await offer(ws, "M")).toMatchObject({ ok: true });
    // The gateway and summary are untouched by a decline.
    expect((await db.select().from(schema.paymentGateways).where(eq(schema.paymentGateways.workspaceId, ws))).length).toBe(1);
  });
});

describe("accepting", () => {
  it("moves ownership in both places, makes the old owner an admin, and removes the old owner's payment keys and daily summary", async () => {
    const ws = await fresh();
    const otherWs = await fresh(); // its own gateway and summary must be left alone
    await offer(ws, "M");
    const r = await respondToOffer(db, ws, uid("M"), "accept");
    expect(r).toMatchObject({ ok: true, decision: "accept", fromName: names.O, toName: names.M, workspaceName: NAME });
    expect(await ownerCol(ws)).toBe(uid("M"));
    expect(await owners(ws)).toEqual([uid("M")]);
    expect(await roleOf(ws, "O")).toBe("admin");
    expect(await roleOf(ws, "A")).toBe("admin"); // others untouched
    expect(await roleOf(ws, "C")).toBe("accountant");
    expect(await db.select().from(schema.paymentGateways).where(eq(schema.paymentGateways.workspaceId, ws))).toHaveLength(0);
    expect(await db.select().from(schema.ownerDigests).where(eq(schema.ownerDigests.workspaceId, ws))).toHaveLength(0);
    expect(await db.select().from(schema.paymentGateways).where(eq(schema.paymentGateways.workspaceId, otherWs))).toHaveLength(1);
    expect(await db.select().from(schema.ownerDigests).where(eq(schema.ownerDigests.workspaceId, otherWs))).toHaveLength(1);
    expect(await ownerCol(otherWs)).toBe(uid("O"));
    expect((await offers(ws))[0].status).toBe("accepted");
    expect((await offers(ws))[0].resolvedAt).not.toBeNull();
  });

  it("works for an accountant too (they become the owner)", async () => {
    const ws = await fresh();
    await offer(ws, "C");
    expect(await respondToOffer(db, ws, uid("C"), "accept")).toMatchObject({ ok: true });
    expect(await roleOf(ws, "C")).toBe("owner");
    expect(await ownerCol(ws)).toBe(uid("C"));
  });

  it("only the chosen person can answer, only in their own workspace, only once, and not after it expires", async () => {
    const ws = await fresh();
    const otherWs = await fresh();
    await offer(ws, "A");
    for (const k of ["M", "C", "O", "X"] as K[]) expect(await respondToOffer(db, ws, uid(k), "accept"), k).toEqual({ ok: false, reason: "invalid" });
    expect(await respondToOffer(db, otherWs, uid("A"), "accept")).toEqual({ ok: false, reason: "invalid" }); // wrong workspace
    expect(await ownerCol(ws)).toBe(uid("O"));
    expect(await respondToOffer(db, ws, uid("A"), "accept", new Date(Date.now() + (OFFER_DAYS + 1) * DAY))).toEqual({ ok: false, reason: "invalid" }); // expired
    expect(await ownerCol(ws)).toBe(uid("O"));
    expect(await respondToOffer(db, ws, uid("A"), "accept")).toMatchObject({ ok: true });
    expect(await respondToOffer(db, ws, uid("A"), "accept")).toEqual({ ok: false, reason: "invalid" }); // used up
    expect(await owners(ws)).toEqual([uid("A")]);
  });

  it("is refused if the person was removed, or the owner changed, since the offer", async () => {
    const ws = await fresh();
    await offer(ws, "A");
    await db.delete(schema.workspaceMembers).where(and(eq(schema.workspaceMembers.workspaceId, ws), eq(schema.workspaceMembers.userId, uid("A"))));
    expect(await respondToOffer(db, ws, uid("A"), "accept")).toEqual({ ok: false, reason: "invalid" });
    expect(await ownerCol(ws)).toBe(uid("O"));
    // The owner column and the role no longer agree (corrupt data): refuse rather than guess.
    const ws2 = await fresh();
    await offer(ws2, "A");
    await db.update(schema.workspaceMembers).set({ role: "admin" }).where(and(eq(schema.workspaceMembers.workspaceId, ws2), eq(schema.workspaceMembers.userId, uid("O"))));
    expect(await respondToOffer(db, ws2, uid("A"), "accept")).toEqual({ ok: false, reason: "invalid" });
    expect(await ownerCol(ws2)).toBe(uid("O"));
  });

  it("is refused if a paid subscription started after the offer, and the offer stays open", async () => {
    const ws = await fresh();
    await offer(ws, "A");
    await db.insert(schema.subscriptions).values({ workspaceId: ws, razorpaySubscriptionId: `sub_${n}`, status: "active", currentPeriodEnd: new Date(Date.now() + 20 * DAY) });
    expect(await respondToOffer(db, ws, uid("A"), "accept")).toEqual({ ok: false, reason: "subscription" });
    expect(await ownerCol(ws)).toBe(uid("O"));
    expect(await getOpenOffer(db, ws)).not.toBeNull();
  });

  it("never leaves two owners or none, even when an accept races a role change, a removal or a second accept", async () => {
    for (let i = 0; i < 4; i++) {
      const ws = await fresh();
      await offer(ws, "A");
      const owner = { userId: uid("O"), role: "owner" as WorkspaceRole };
      const racers = [
        () => respondToOffer(db, ws, uid("A"), "accept"),
        () => changeRole(db, ws, owner, uid("A"), "member"),
        () => removeMember(db, ws, owner, uid("M")),
        () => respondToOffer(db, ws, uid("A"), "accept"),
        () => createInvite(db, ws, owner, { email: `new${i}@example.com`, role: "member" }),
      ];
      const order = i % 2 ? racers : [...racers].reverse();
      await Promise.all(order.map((f) => f()));
      const o = await owners(ws);
      expect(o, `run ${i}`).toHaveLength(1);
      expect(await ownerCol(ws), `run ${i}`).toBe(o[0]);
    }
  });
});

describe("after the handover", () => {
  it("the new owner has the owner powers and the old owner does not, and the old owner can leave", async () => {
    const ws = await fresh();
    await offer(ws, "A");
    await respondToOffer(db, ws, uid("A"), "accept");
    expect(await roleOf(ws, "A")).toBe("owner");
    for (const a of ["billing", "gateway", "digest", "data_export", "ownership"] as const) {
      expect(can("owner", a), a).toBe(true);
      expect(can((await roleOf(ws, "O")) as WorkspaceRole, a), a).toBe(false);
    }
    expect(await hasOtherMembers(db, ws)).toBe(true);
    expect(await leaveWorkspace(db, ws, uid("O"))).toBe("ok"); // the old owner may leave now
    expect(await leaveWorkspace(db, ws, uid("A"))).toBe("owner"); // the new owner may not
    // The old owner owns nothing any more, so deleting their account would not remove this workspace.
    const owned = await db.select().from(schema.workspaces).where(eq(schema.workspaces.ownerUserId, uid("O")));
    expect(owned.find((w) => w.id === ws)).toBeUndefined();
  });

  it("the new owner can make their own offer, and invite people", async () => {
    const ws = await fresh();
    await offer(ws, "A");
    await respondToOffer(db, ws, uid("A"), "accept");
    expect(await offer(ws, "O", { actor: "A" })).toMatchObject({ ok: true }); // handing it back works the same way
    expect(await offer(ws, "M", { actor: "O" })).toEqual({ ok: false, reason: "forbidden" });
  });

  it("the trial still counts from when the workspace was created, whoever owns it", async () => {
    const ws = await fresh();
    const before = await workspaceStartedAt(db, ws);
    const state = (at: Date) => trialState({ signedUpAt: at, billingOn: true, subscribed: false, now: new Date(at.getTime() + 3 * DAY), days: 14, launchDate: null });
    const s1 = state(before!);
    await offer(ws, "M");
    await respondToOffer(db, ws, uid("M"), "accept");
    const after = await workspaceStartedAt(db, ws);
    expect(after?.getTime()).toBe(before?.getTime());
    expect(state(after!)).toEqual(s1);
  });
});

describe("deleting the account while an offer is open", () => {
  it("is blocked for the owner until the offer is withdrawn, answered or expired", async () => {
    // Earlier tests left open offers from this owner in other workspaces; close them so this test sees only its own.
    await db.update(schema.ownershipTransfers).set({ status: "cancelled" }).where(eq(schema.ownershipTransfers.status, "pending"));
    const ws = await fresh();
    expect(await hasOpenOfferFrom(db, uid("O"))).toBe(false);
    await offer(ws, "A");
    expect(await hasOpenOfferFrom(db, uid("O"))).toBe(true);
    expect(await hasOpenOfferFrom(db, uid("A"))).toBe(false);
    expect(await hasOpenOfferFrom(db, uid("O"), new Date(Date.now() + (OFFER_DAYS + 1) * DAY))).toBe(false);
    await cancelOffer(db, ws, { userId: uid("O") });
    expect(await hasOpenOfferFrom(db, uid("O"))).toBe(false);
  });
});

describe("the data export", () => {
  it("lists offers by name, never by account id", async () => {
    const ws = await fresh();
    await offer(ws, "A");
    await respondToOffer(db, ws, uid("A"), "decline");
    const out = (await exportAccountData(db, ws, uid("O"))) as unknown as { ownershipOffers: { status: string; from: string; to: string }[] };
    expect(out.ownershipOffers).toEqual([expect.objectContaining({ status: "declined", from: names.O, to: names.A })]);
    expect(JSON.stringify(out.ownershipOffers)).not.toContain("ho_");
  });
});

describe("routes", () => {
  const post = (body: unknown) => new Request("https://app.example.com/api/team/ownership", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const del = () => new Request("https://app.example.com/api/team/ownership", { method: "DELETE" });
  const answer = (body: unknown) => new Request("https://app.example.com/api/team/ownership/respond", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const as = (ws: string, k: K, role: WorkspaceRole) => {
    sess = { workspaceId: ws, role, id: uid(k), name: names[k], email: `${k.toLowerCase()}@example.com` };
  };

  it("need a session", async () => {
    sess = null;
    expect((await offerRoute(post({}))).status).toBe(401);
    expect((await cancelRoute(del())).status).toBe(401);
    expect((await respondRoute(answer({ decision: "accept" }))).status).toBe(401);
  });

  it("offering needs the owner role; every other role gets 403 and nothing is created", async () => {
    const ws = await fresh();
    for (const [k, role] of [["A", "admin"], ["M", "member"], ["C", "accountant"]] as [K, WorkspaceRole][]) {
      as(ws, k, role);
      expect((await offerRoute(post({ userId: uid("M"), confirmName: NAME }))).status, role).toBe(403);
      expect((await cancelRoute(del())).status, role).toBe(403);
    }
    expect(await offers(ws)).toHaveLength(0);
  });

  it("offers, emails the person, records an activity line with names only, then the person accepts", async () => {
    const ws = await fresh();
    sent.length = 0;
    as(ws, "O", "owner");
    expect((await offerRoute(post({ userId: "", confirmName: NAME }))).status).toBe(422);
    expect((await offerRoute(post({ userId: uid("A"), confirmName: "wrong" }))).status).toBe(422);
    expect((await offerRoute(post("not json"))).status).toBe(422);
    const res = await offerRoute(post({ userId: uid("A"), confirmName: NAME }));
    expect(res.status).toBe(201);
    expect((await res.json()).emailSent).toBe(true);
    expect(sent).toEqual([{ to: "a@example.com", subject: expect.stringContaining("hand") }]);
    expect((await offerRoute(post({ userId: uid("M"), confirmName: NAME }))).status).toBe(409); // already waiting

    // Someone else cannot answer it; a bad answer is refused.
    as(ws, "M", "member");
    expect((await respondRoute(answer({ decision: "accept" }))).status).toBe(404);
    as(ws, "A", "admin");
    expect((await respondRoute(answer({ decision: "maybe" }))).status).toBe(422);
    expect((await respondRoute(answer({ userId: uid("M"), decision: "accept" }))).status).toBe(200); // a user id in the body is ignored: the session decides
    expect(await ownerCol(ws)).toBe(uid("A"));
    expect(await roleOf(ws, "O")).toBe("admin");
    const log = await db.select({ action: schema.auditLog.action, summary: schema.auditLog.summary }).from(schema.auditLog).where(eq(schema.auditLog.workspaceId, ws));
    expect(log.map((l) => l.action).sort()).toEqual(["team.ownership_accept", "team.ownership_offer"]);
    expect(JSON.stringify(log)).not.toContain("@example.com");
    expect(log.find((l) => l.action === "team.ownership_accept")?.summary).toBe(`${names.A} accepted ownership from ${names.O}`);
  });

  it("still makes the offer when the email cannot be sent, and says so", async () => {
    const ws = await fresh();
    as(ws, "O", "owner");
    mailMode = "fail";
    const res = await offerRoute(post({ userId: uid("A"), confirmName: NAME }));
    mailMode = "ok";
    expect(res.status).toBe(201);
    expect((await res.json()).emailSent).toBe(false);
    expect(await getOpenOffer(db, ws)).not.toBeNull();
    const log = await db.select({ summary: schema.auditLog.summary }).from(schema.auditLog).where(eq(schema.auditLog.workspaceId, ws));
    expect(log[0].summary).toContain("email could not be sent");
  });

  it("the owner can withdraw, and the person can decline", async () => {
    const ws = await fresh();
    as(ws, "O", "owner");
    await offerRoute(post({ userId: uid("A"), confirmName: NAME }));
    expect((await cancelRoute(del())).status).toBe(200);
    expect((await cancelRoute(del())).status).toBe(404);
    await offerRoute(post({ userId: uid("M"), confirmName: NAME }));
    as(ws, "M", "member");
    expect((await respondRoute(answer({ decision: "decline" }))).status).toBe(200);
    expect(await ownerCol(ws)).toBe(uid("O"));
    expect((await respondRoute(answer({ decision: "accept" }))).status).toBe(404);
  });

  it("explains a subscription refusal in plain words", async () => {
    const ws = await fresh();
    await db.insert(schema.subscriptions).values({ workspaceId: ws, razorpaySubscriptionId: `sub_route_${n}`, status: "active", currentPeriodEnd: null });
    as(ws, "O", "owner");
    const res = await offerRoute(post({ userId: uid("A"), confirmName: NAME }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain("Plan and billing");
  });
});

describe("the offer email", () => {
  it("is one line in the subject, names the workspace and the person, and links to Settings", () => {
    const m = ownershipOfferEmail({ to: "a@example.com", workspaceName: "Studio\nBCC: evil@x.com", fromName: "Olivia\r\nSubject: x", days: 7, url: "https://app.example.com/settings" });
    expect(m.subject).not.toMatch(/[\r\n]/);
    expect(m.subject).toContain("hand");
    expect(m.text).toContain("https://app.example.com/settings");
    expect(m.text).toMatch(/Nothing changes unless you accept/);
    expect(m.text).toMatch(/7 days/);
    expect(m.to).toBe("a@example.com");
  });
});

describe("the Team screen", () => {
  const members = [
    { userId: "o", name: "Olivia", email: "o@example.com", role: "owner" as const },
    { userId: "a", name: "Adam", email: "a@example.com", role: "admin" as const },
    { userId: "m", name: "Maya", email: "m@example.com", role: "member" as const },
  ];
  const render = (over: Record<string, unknown>) =>
    renderToStaticMarkup(createElement(TeamPanel, { workspaceName: "Olivia's Studio", myUserId: "o", myRole: "owner", members, invites: [], maxMembers: 5, canManageTeam: true, ...over } as never));

  it("the owner sees the hand-over button, with nothing else about it until they press it", () => {
    const html = render({});
    expect(html).toContain("Hand over ownership");
    expect(html).toContain("Hand over ownership…");
    expect(html).not.toContain("Send the offer");
  });
  it("an owner with nobody else is told to invite someone first", () => {
    expect(render({ members: [members[0]] })).toContain("first invite them");
  });
  it("a subscription is explained instead of offering a button that would fail", () => {
    const html = render({ handoverBlockedReason: subscriptionBlockMessage });
    expect(html).toContain("Plan and billing");
    expect(html).not.toContain("Hand over ownership…");
  });
  it("the owner sees who the offer waits for, with a way to cancel", () => {
    const html = render({ offer: { fromName: "Olivia", toUserId: "a", toName: "Adam", expiresLabel: "5 Jan 2027" } });
    expect(html).toContain("Waiting for Adam");
    expect(html).toContain("5 Jan 2027");
    expect(html).toContain("Cancel offer");
  });
  it("the chosen person sees the offer, what changes, and Accept and Decline; nobody else does", () => {
    const offer = { fromName: "Olivia", toUserId: "a", toName: "Adam", expiresLabel: "5 Jan 2027" };
    const mine = render({ myUserId: "a", myRole: "admin", offer });
    for (const t of ["Olivia offers you ownership of Olivia&#x27;s Studio", "Accept ownership", "Decline", "online-payment keys are removed", "daily summary email is switched off"]) expect(mine).toContain(t);
    const other = render({ myUserId: "m", myRole: "member", offer });
    expect(other).not.toContain("offers you ownership");
    expect(other).not.toContain("Accept ownership");
    expect(other).not.toContain("Hand over ownership");
    const admin = render({ myUserId: "a", myRole: "admin", offer: null });
    expect(admin).not.toContain("Hand over ownership");
  });
});
