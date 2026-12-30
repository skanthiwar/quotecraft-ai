import { readFileSync, readdirSync, statSync } from "node:fs";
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
let who: { id: string; name: string; email: string } | null = null;
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));
vi.mock("next/link", () => ({ default: (p: { href: string; children: unknown; className?: string }) => createElement("a", { href: p.href, className: p.className }, p.children as never) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth/session", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth/session")>()),
  getSessionFromRequest: async () => (sess ? { user: { id: sess.id, name: sess.name, email: sess.email }, workspaceId: sess.workspaceId, role: sess.role } : null),
  getUserFromRequest: async () => who,
  unauthorized: () => Response.json({ error: "Your session has ended." }, { status: 401 }),
}));

import { POST as inviteRoute } from "@/app/api/team/invites/route";
import { DELETE as cancelRoute } from "@/app/api/team/invites/[id]/route";
import { PUT as roleRoute, DELETE as removeRoute } from "@/app/api/team/members/[userId]/route";
import { POST as leaveRoute } from "@/app/api/team/leave/route";
import { POST as joinRoute } from "@/app/api/team/join/route";
import { POST as switchRoute } from "@/app/api/workspace/switch/route";
import { POST as expensePost } from "@/app/api/expenses/route";
import { DELETE as expenseDelete } from "@/app/api/expenses/[id]/route";
import { POST as documentPost } from "@/app/api/documents/route";
import { DELETE as documentDelete } from "@/app/api/documents/[id]/route";
import { PUT as numberingPut } from "@/app/api/settings/numbering/route";
import { PUT as gatewayPut } from "@/app/api/settings/gateway/route";
import { PUT as digestPut } from "@/app/api/settings/digest/route";
import { POST as subscribePost } from "@/app/api/billing/subscribe/route";
import { GET as exportGet } from "@/app/api/account/export/route";
import { GET as profitGet } from "@/app/api/reports/profit/route";
import { GET as gstGet } from "@/app/api/reports/gst-register/route";
import { PUT as profilePut } from "@/app/api/business/profile/route";
import { POST as recurringPost } from "@/app/api/recurring/route";
import { POST as clientsPost } from "@/app/api/clients/route";
import { DELETE as templateDelete } from "@/app/api/templates/[id]/route";
import { POST as paymentPost } from "@/app/api/invoices/[id]/payments/route";
import { PUT as statusPut } from "@/app/api/documents/[id]/status/route";
import { NotAllowed } from "@/components/app/not-allowed";
import { allowedNavHrefs } from "@/components/app/nav-items";
import { TeamPanel } from "@/components/settings/team-panel";
import { ExpenseForm } from "@/components/expenses/expense-form";
import { emptyExpense } from "@/lib/expenses/form-values";
import { QuotationBuilder } from "@/components/quotation/quotation-builder";
import { ClientForm } from "@/components/clients/client-form";
import { emptyClient } from "@/lib/clients/form-values";
import { exportAccountData } from "@/lib/account/export";
import { actions, assignableRoles, can, canManage, denyUnless, PERMISSIONS, roleLabels } from "@/lib/auth/permissions";
import { withWorkspace } from "@/lib/auth/session";
import { WORKSPACE_COOKIE, workspaceCookie, workspaceFromCookieHeader } from "@/lib/auth/workspace-cookie";
import { todayIst } from "@/lib/dates";
import { prepareDocument } from "@/lib/documents/prepare";
import { changeDocumentStatus, createDocument } from "@/lib/documents/repo";
import { invitationEmail } from "@/lib/email/templates";
import {
  INVITE_DAYS, MAX_MEMBERS, acceptInvite, cancelInvite, changeRole, createInvite, hasOtherMembers, hashToken, leaveWorkspace, listMembers, listMyWorkspaces, listPendingInvites, previewInvite, removeMember,
} from "./repo";

const ROLES: WorkspaceRole[] = ["owner", "admin", "member", "accountant"];

describe("the permission table", () => {
  it("is exactly the table in the design note", () => {
    const expected: Record<WorkspaceRole, string[]> = {
      owner: [...actions],
      admin: ["view", "write", "delete", "automation", "settings", "activity", "team"],
      member: ["view", "write"],
      accountant: ["view"],
    };
    for (const r of ROLES) expect([...PERMISSIONS[r]].sort(), r).toEqual([...expected[r]].sort());
  });
  it("only the owner has the owner-only actions", () => {
    for (const a of ["gateway", "digest", "billing", "data_export", "ownership"] as const) {
      expect(ROLES.filter((r) => can(r, a)), a).toEqual(["owner"]);
    }
  });
  it("says no to anything unexpected", () => {
    expect(can(undefined, "view")).toBe(false);
    expect(can(null, "view")).toBe(false);
    expect(can("superuser" as WorkspaceRole, "view")).toBe(false);
    expect(can("owner", "launch_missiles" as never)).toBe(false);
  });
  it("the accountant can never write, delete or change anything", () => {
    for (const a of actions) if (a !== "view") expect(can("accountant", a), a).toBe(false);
  });
  it("denyUnless answers a plain 403, or nothing", async () => {
    expect(denyUnless({ role: "member" }, "write")).toBeNull();
    const r = denyUnless({ role: "accountant" }, "write")!;
    expect(r.status).toBe(403);
    expect((await r.json()).error).toMatch(/role/i);
  });
  it("who may manage whom", () => {
    expect(canManage("owner", "admin")).toBe(true);
    expect(canManage("owner", "owner")).toBe(false);
    expect(canManage("admin", "member")).toBe(true);
    expect(canManage("admin", "accountant")).toBe(true);
    expect(canManage("admin", "admin")).toBe(false);
    expect(canManage("admin", "owner")).toBe(false);
    expect(canManage("member", "member")).toBe(false);
    expect(canManage("accountant", "member")).toBe(false);
    expect(assignableRoles("owner")).toEqual(["admin", "member", "accountant"]);
    expect(assignableRoles("admin")).toEqual(["member", "accountant"]);
    expect(assignableRoles("member")).toEqual([]);
    expect(assignableRoles("accountant")).toEqual([]);
  });
  it("the accountant's menu leaves out proposals and templates", () => {
    expect(allowedNavHrefs("accountant")).not.toContain("/proposals");
    expect(allowedNavHrefs("accountant")).not.toContain("/templates");
    expect(allowedNavHrefs("accountant")).toContain("/invoices");
    expect(allowedNavHrefs("member")).toContain("/proposals");
  });
});

/** The check that stops a forgotten permission from shipping. */
describe("every route names the permission it needs", () => {
  const root = path.join(process.cwd(), "src/app/api");
  const files: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = path.join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (f === "route.ts") files.push(p);
    }
  };
  walk(root);
  const rel = (p: string) => path.relative(root, p).replace(/\\/g, "/").replace(/\/route\.ts$/, "");

  // Open on purpose, each with its own protection. Adding to this list should be a conscious, reviewed decision.
  const OPEN_BY_DESIGN: Record<string, string> = {
    "auth/[...all]": "sign-in and sign-up: the auth library",
    health: "uptime check, reveals nothing",
    "billing/webhook": "Razorpay signature",
    "payments/webhook/[hook]": "per-owner webhook secret",
    "cron/recurring": "CRON_SECRET",
    "cron/reminders": "CRON_SECRET",
    "share/[token]/pdf": "unguessable share link",
    "share/[token]/pay": "unguessable share link",
    "share/statement/[token]/pdf": "unguessable share link",
    "share/[token]/logo": "unguessable share link; only that business's logo",
    "share/statement/[token]/logo": "unguessable share link; only that business's logo",
    "portal/[token]/logo": "unguessable portal link; only that business's logo",
    "invoices/pdf": "delegates to the shared PDF handler, which checks the permission",
    "quotations/pdf": "delegates to the shared PDF handler, which checks the permission",
    "credit-notes/pdf": "delegates to the shared PDF handler, which checks the permission",
    // The next few only PEEK at a session to avoid counting the owner's own visits as client views. They never act on it.
    "portal/[token]/view": "peek only",
    "share/[token]/paid": "peek only",
    "share/[token]/respond": "peek only",
    "share/[token]/view": "peek only",
    "share/statement/[token]/view": "peek only",
    // These run before a person is in a workspace, or choose between workspaces.
    "team/join": "signed-in person, no workspace yet",
    "workspace/switch": "signed-in person, chooses a workspace",
  };

  it("finds the routes", () => expect(files.length).toBeGreaterThan(60));

  it("each route checks a permission, or is open by design and says why", () => {
    const missing: string[] = [];
    for (const f of files) {
      const name = rel(f);
      const src = readFileSync(f, "utf8");
      if (name in OPEN_BY_DESIGN) continue;
      const handlers = (src.match(/export (async function|const) (GET|POST|PUT|PATCH|DELETE)\b/g) ?? []).length;
      const checks = (src.match(/denyUnless\(session, "/g) ?? []).length;
      if (checks !== handlers) missing.push(`${name}: ${handlers} handlers, ${checks} permission checks`);
    }
    expect(missing).toEqual([]);
  });

  it("the open-by-design list has no stale entries, and 'peek only' routes never act on the session", () => {
    const names = new Set(files.map(rel));
    for (const k of Object.keys(OPEN_BY_DESIGN)) expect(names.has(k), `${k} is listed but does not exist`).toBe(true);
    for (const [k, why] of Object.entries(OPEN_BY_DESIGN)) {
      if (why !== "peek only") continue;
      const src = readFileSync(path.join(root, k, "route.ts"), "utf8");
      expect(src, k).toMatch(/getSessionFromRequest\(request\)\.catch\(\(\) => null\)/);
      expect(src, k).not.toMatch(/session\.workspaceId[^\n]*(insert|update|delete)/i);
    }
  });

  it("the shared PDF handler checks the permission, and the three delegating routes use it", () => {
    expect(readFileSync(path.join(process.cwd(), "src/lib/pdf/quote-pdf-handler.ts"), "utf8")).toMatch(/denyUnless\(session, "view"\)/);
    for (const n of ["invoices/pdf", "quotations/pdf", "credit-notes/pdf"]) expect(readFileSync(path.join(root, n, "route.ts"), "utf8"), n).toContain("handleQuotePdf");
  });

  it("only the two workspace-less routes read the person without a workspace", () => {
    const users = files.filter((f) => /getUserFromRequest/.test(readFileSync(f, "utf8"))).map(rel).sort();
    expect(users).toEqual(["team/join", "workspace/switch"]);
  });

  it("every workspace-scoped route is covered by the sign-in guard or is an API that checks for itself", () => {
    // Pages are guarded by proxy.ts; the API routes answer 401 themselves. This keeps the new /expenses page covered.
    expect(readFileSync(path.join(process.cwd(), "src/proxy.ts"), "utf8")).toContain('"/expenses/:path*"');
  });
});

describe("teams (real migrations, in-memory Postgres)", () => {
  let n = 0;
  beforeAll(async () => {
    db = drizzle(new PGlite(), { schema }) as unknown as AppDb;
    await migrate(db as never, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  });

  async function person(email?: string, name = "Person") {
    n += 1;
    const id = `tm${n}`;
    const mail = email ?? `${id}@example.com`;
    await db.insert(schema.user).values({ id, name, email: mail, emailVerified: true });
    // Like sign-up: everyone gets their own personal workspace.
    const [w] = await db.insert(schema.workspaces).values({ name: `${name}'s workspace`, ownerUserId: id }).returning();
    await db.insert(schema.workspaceMembers).values({ workspaceId: w.id, userId: id, role: "owner" });
    return { id, email: mail, name, personal: w.id };
  }
  /** An owner with a workspace, plus any number of members with the given roles who really joined through an invitation. */
  async function team(roles: WorkspaceRole[] = []) {
    const owner = await person(undefined, "Olive Owner");
    const members: { id: string; email: string; name: string; personal: string; role: WorkspaceRole }[] = [];
    for (const role of roles) {
      const p = await person(undefined, `Pat ${role}`);
      const inv = await createInvite(db, owner.personal, { userId: owner.id, role: "owner" }, { email: p.email, role });
      if (!inv.ok) throw new Error(`invite ${inv.reason}`);
      const acc = await acceptInvite(db, p, inv.token);
      if (!acc.ok) throw new Error(`accept ${acc.reason}`);
      members.push({ ...p, role });
    }
    return { owner, ws: owner.personal, members };
  }
  const asRole = (ws: string, role: WorkspaceRole, p: { id: string; email: string; name: string }) => {
    sess = { workspaceId: ws, role, id: p.id, name: p.name, email: p.email };
    who = { id: p.id, name: p.name, email: p.email };
  };
  const j = (method: string, payload?: unknown, cookie?: string) =>
    new Request("https://app.example.com/api/x", { method, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: payload === undefined ? undefined : JSON.stringify(payload) });
  const ctx = <T extends Record<string, string>>(o: T) => ({ params: Promise.resolve(o) });
  const UUID0 = "00000000-0000-4000-8000-000000000000";

  describe("invitations", () => {
    it("the owner can invite an admin, a member and an accountant; the link is a secret that is stored only as a hash", async () => {
      const { owner, ws } = await team();
      for (const role of ["admin", "member", "accountant"] as const) {
        const r = await createInvite(db, ws, { userId: owner.id, role: "owner" }, { email: ` New.${role}@Example.com `, role });
        expect(r.ok).toBe(true);
        if (!r.ok) continue;
        expect(r.token.length).toBeGreaterThanOrEqual(43);
        const [row] = await db.select().from(schema.workspaceInvites).where(eq(schema.workspaceInvites.id, r.id));
        expect(row.email).toBe(`new.${role}@example.com`);
        expect(row.tokenHash).toBe(hashToken(r.token));
        expect(row.tokenHash).not.toContain(r.token);
        expect(JSON.stringify(row)).not.toContain(r.token);
        expect(row.expiresAt.getTime()).toBeGreaterThan(Date.now() + (INVITE_DAYS - 1) * 86400_000);
      }
    });
    it("an admin can invite members and accountants only; a member or accountant cannot invite at all", async () => {
      const { ws, members } = await team(["admin"]);
      const admin = { userId: members[0].id, role: "admin" as const };
      expect(await createInvite(db, ws, admin, { email: "a@x.com", role: "admin" })).toEqual({ ok: false, reason: "role" });
      expect(await createInvite(db, ws, admin, { email: "b@x.com", role: "owner" })).toEqual({ ok: false, reason: "role" });
      expect((await createInvite(db, ws, admin, { email: "c@x.com", role: "member" })).ok).toBe(true);
      expect((await createInvite(db, ws, admin, { email: "d@x.com", role: "accountant" })).ok).toBe(true);
      for (const role of ["member", "accountant"] as const) expect(await createInvite(db, ws, { userId: "x", role }, { email: "e@x.com", role: "member" })).toEqual({ ok: false, reason: "role" });
    });
    it("the owner role can never be handed out, and junk emails and roles are refused", async () => {
      const { owner, ws } = await team();
      const me = { userId: owner.id, role: "owner" as const };
      expect(await createInvite(db, ws, me, { email: "x@x.com", role: "owner" })).toEqual({ ok: false, reason: "role" });
      expect(await createInvite(db, ws, me, { email: "x@x.com", role: "god" })).toEqual({ ok: false, reason: "role" });
      for (const email of ["", "nope", "a@b", "a b@c.com", "x".repeat(200) + "@x.com"]) expect(await createInvite(db, ws, me, { email, role: "member" }), email).toEqual({ ok: false, reason: "email" });
    });
    it("refuses someone who is already in the workspace (matching the email in any case)", async () => {
      const { owner, ws, members } = await team(["member"]);
      expect(await createInvite(db, ws, { userId: owner.id, role: "owner" }, { email: members[0].email.toUpperCase(), role: "member" })).toEqual({ ok: false, reason: "already_member" });
    });
    it("a newer invitation to the same address replaces the older one: the old link stops working", async () => {
      const { owner, ws } = await team();
      const me = { userId: owner.id, role: "owner" as const };
      const a = await createInvite(db, ws, me, { email: "twice@x.com", role: "member" });
      const b = await createInvite(db, ws, me, { email: "twice@x.com", role: "accountant" });
      if (!a.ok || !b.ok) throw new Error("invite");
      expect(await previewInvite(db, a.token)).toBeNull();
      expect(await previewInvite(db, b.token)).toMatchObject({ role: "accountant", email: "twice@x.com" });
      expect((await listPendingInvites(db, ws)).map((p) => p.email)).toEqual(["twice@x.com"]);
    });
    it("the people cap counts waiting invitations too, so it holds even if everyone accepts", async () => {
      const { owner, ws } = await team(["member", "member"]); // 3 people
      const me = { userId: owner.id, role: "owner" as const };
      expect((await createInvite(db, ws, me, { email: "f1@x.com", role: "member" })).ok).toBe(true); // 4
      expect((await createInvite(db, ws, me, { email: "f2@x.com", role: "member" })).ok).toBe(true); // 5
      expect(await createInvite(db, ws, me, { email: "f3@x.com", role: "member" })).toEqual({ ok: false, reason: "full" });
      // Re-sending to an address that already holds a seat does not need a new one.
      expect((await createInvite(db, ws, me, { email: "f2@x.com", role: "accountant" })).ok).toBe(true);
      expect(MAX_MEMBERS).toBe(5);
    });
    it("cancelling works once, only inside this workspace", async () => {
      const a = await team();
      const b = await team();
      const inv = await createInvite(db, a.ws, { userId: a.owner.id, role: "owner" }, { email: "c1@x.com", role: "member" });
      if (!inv.ok) throw new Error("invite");
      expect(await cancelInvite(db, b.ws, inv.id)).toBe(false); // someone else's workspace
      expect(await previewInvite(db, inv.token)).not.toBeNull();
      expect(await cancelInvite(db, a.ws, inv.id)).toBe(true);
      expect(await cancelInvite(db, a.ws, inv.id)).toBe(false);
      expect(await previewInvite(db, inv.token)).toBeNull();
    });
  });

  describe("accepting", () => {
    it("joins with the invited role, uses the link up, and never adds a second membership", async () => {
      const { owner, ws } = await team();
      const p = await person(undefined, "Newbie");
      const inv = await createInvite(db, ws, { userId: owner.id, role: "owner" }, { email: p.email, role: "accountant" });
      if (!inv.ok) throw new Error("invite");
      expect(await acceptInvite(db, p, inv.token)).toMatchObject({ ok: true, workspaceId: ws, role: "accountant", alreadyMember: false });
      expect(await acceptInvite(db, p, inv.token)).toEqual({ ok: false, reason: "invalid" });
      const rows = await db.select().from(schema.workspaceMembers).where(and(eq(schema.workspaceMembers.workspaceId, ws), eq(schema.workspaceMembers.userId, p.id)));
      expect(rows.length).toBe(1);
      expect(rows[0].role).toBe("accountant");
      expect(await listPendingInvites(db, ws)).toEqual([]);
    });
    it("two accepts at the same instant add exactly one membership", async () => {
      const { owner, ws } = await team();
      const p = await person();
      const inv = await createInvite(db, ws, { userId: owner.id, role: "owner" }, { email: p.email, role: "member" });
      if (!inv.ok) throw new Error("invite");
      const results = await Promise.all([acceptInvite(db, p, inv.token), acceptInvite(db, p, inv.token), acceptInvite(db, p, inv.token)]);
      expect(results.filter((r) => r.ok).length).toBe(1);
      const rows = await db.select().from(schema.workspaceMembers).where(and(eq(schema.workspaceMembers.workspaceId, ws), eq(schema.workspaceMembers.userId, p.id)));
      expect(rows.length).toBe(1);
    });
    it("a different email cannot use the link, and the link stays usable for the right person", async () => {
      const { owner, ws } = await team();
      const right = await person();
      const wrong = await person();
      const inv = await createInvite(db, ws, { userId: owner.id, role: "owner" }, { email: right.email, role: "member" });
      if (!inv.ok) throw new Error("invite");
      expect(await acceptInvite(db, wrong, inv.token)).toEqual({ ok: false, reason: "email_mismatch" });
      expect((await listMembers(db, ws)).some((m) => m.userId === wrong.id)).toBe(false);
      expect((await acceptInvite(db, { id: right.id, email: right.email.toUpperCase() }, inv.token)).ok).toBe(true);
    });
    it("expired, cancelled, unknown and junk tokens all look the same: invalid", async () => {
      const { owner, ws } = await team();
      const p = await person();
      const me = { userId: owner.id, role: "owner" as const };
      const old = new Date(Date.now() - (INVITE_DAYS + 1) * 86400_000);
      const expired = await createInvite(db, ws, me, { email: p.email, role: "member" }, old);
      if (!expired.ok) throw new Error("invite");
      expect(await acceptInvite(db, p, expired.token)).toEqual({ ok: false, reason: "invalid" });
      expect(await previewInvite(db, expired.token)).toBeNull();
      const c = await createInvite(db, ws, me, { email: p.email, role: "member" });
      if (!c.ok) throw new Error("invite");
      await cancelInvite(db, ws, c.id);
      expect(await acceptInvite(db, p, c.token)).toEqual({ ok: false, reason: "invalid" });
      for (const t of ["", "nope", "a".repeat(500), hashToken("x"), "' or 1=1 --"]) {
        expect(await acceptInvite(db, p, t), t).toEqual({ ok: false, reason: "invalid" });
        expect(await previewInvite(db, t), t).toBeNull();
      }
    });
    it("a link for one workspace never joins another", async () => {
      const a = await team();
      const b = await team();
      const p = await person();
      const inv = await createInvite(db, a.ws, { userId: a.owner.id, role: "owner" }, { email: p.email, role: "member" });
      if (!inv.ok) throw new Error("invite");
      const r = await acceptInvite(db, p, inv.token);
      expect(r).toMatchObject({ ok: true, workspaceId: a.ws });
      expect((await listMembers(db, b.ws)).some((m) => m.userId === p.id)).toBe(false);
    });
    it("a full workspace refuses to add one more, even from an older invitation", async () => {
      const { owner, ws } = await team(["member", "member", "member"]); // 4 people
      const p = await person();
      const q = await person();
      const me = { userId: owner.id, role: "owner" as const };
      const a = await createInvite(db, ws, me, { email: p.email, role: "member" }); // 5th seat held
      if (!a.ok) throw new Error("invite");
      expect((await acceptInvite(db, p, a.token)).ok).toBe(true);
      // Force a stray extra invitation in (as if the cap changed): acceptance must still refuse.
      await db.insert(schema.workspaceInvites).values({ workspaceId: ws, email: q.email, role: "member", tokenHash: hashToken("stray"), expiresAt: new Date(Date.now() + 86400_000) });
      expect(await acceptInvite(db, q, "stray")).toEqual({ ok: false, reason: "full" });
    });
    it("someone who is already a member just uses the link up and keeps their role", async () => {
      const { owner, ws, members } = await team(["admin"]);
      await db.insert(schema.workspaceInvites).values({ workspaceId: ws, email: members[0].email, role: "accountant", tokenHash: hashToken("again"), expiresAt: new Date(Date.now() + 86400_000) });
      expect(await acceptInvite(db, members[0], "again")).toMatchObject({ ok: true, role: "admin", alreadyMember: true });
      expect((await listMembers(db, ws)).find((m) => m.userId === members[0].id)?.role).toBe("admin");
      void owner;
    });
  });

  describe("roles, removing and leaving", () => {
    it("the owner changes roles; an admin only between member and accountant; nobody changes their own or the owner's", async () => {
      const { owner, ws, members } = await team(["admin", "member", "accountant"]);
      const [admin, member, acc] = members;
      const own = { userId: owner.id, role: "owner" as const };
      const adm = { userId: admin.id, role: "admin" as const };
      expect(await changeRole(db, ws, own, member.id, "admin")).toBe("ok");
      expect(await changeRole(db, ws, own, member.id, "member")).toBe("ok");
      expect(await changeRole(db, ws, own, member.id, "owner")).toBe("role");
      expect(await changeRole(db, ws, own, member.id, "root")).toBe("role");
      expect(await changeRole(db, ws, adm, member.id, "accountant")).toBe("ok");
      expect(await changeRole(db, ws, adm, acc.id, "admin")).toBe("role"); // cannot promote to admin
      expect(await changeRole(db, ws, adm, admin.id, "member")).toBe("forbidden"); // not yourself
      expect(await changeRole(db, ws, adm, owner.id, "member")).toBe("forbidden"); // not the owner
      expect(await changeRole(db, ws, own, owner.id, "admin")).toBe("forbidden"); // owner cannot demote themself
      expect(await changeRole(db, ws, { userId: member.id, role: "member" }, acc.id, "member")).toBe("forbidden");
      expect(await changeRole(db, ws, own, "nobody", "member")).toBe("not_found");
      expect((await listMembers(db, ws)).filter((m) => m.role === "owner").length).toBe(1); // always exactly one owner
    });
    it("an admin cannot touch another admin, and cannot remove the owner", async () => {
      const { owner, ws, members } = await team(["admin", "admin", "member"]);
      const adm = { userId: members[0].id, role: "admin" as const };
      expect(await removeMember(db, ws, adm, members[1].id)).toBe("forbidden");
      expect(await changeRole(db, ws, adm, members[1].id, "member")).toBe("forbidden");
      expect(await removeMember(db, ws, adm, owner.id)).toBe("forbidden");
      expect(await removeMember(db, ws, adm, members[2].id)).toBe("ok");
      expect((await listMembers(db, ws)).length).toBe(3);
    });
    it("the last owner can never be removed, by anyone", async () => {
      const { owner, ws, members } = await team(["admin"]);
      expect(await removeMember(db, ws, { userId: members[0].id, role: "admin" }, owner.id)).toBe("forbidden");
      expect(await removeMember(db, ws, { userId: owner.id, role: "owner" }, owner.id)).toBe("forbidden"); // not even themselves
      expect((await listMembers(db, ws))[0].role).toBe("owner");
    });
    it("removing someone ends their access on the very next request, and does not touch their own workspace or the documents they made", async () => {
      const { owner, ws, members } = await team(["member"]);
      const m = members[0];
      const before = await withWorkspace({ id: m.id, name: m.name, email: m.email }, ws);
      expect(before).toMatchObject({ workspaceId: ws, role: "member" });
      const p = prepareDocument({ type: "quotation", issueDate: todayIst(), validUntil: todayIst(), clientName: "Acme", title: "T", notes: "", form: { currency: "INR", lines: [{ id: "a", description: "Work", quantity: "1", unitPrice: "100" }], discountKind: "none", discountValue: "", taxKind: "none", gstRatePercent: "0" } });
      if (!p.ok) throw new Error(p.error);
      const doc = await createDocument(db, ws, m.id, p.doc);
      if (!doc.ok) throw new Error("create");
      expect(await removeMember(db, ws, { userId: owner.id, role: "owner" }, m.id)).toBe("ok");
      // Their cookie still names the workspace, but they are no longer in it: they fall back to their own.
      const after = await withWorkspace({ id: m.id, name: m.name, email: m.email }, ws);
      expect(after).toMatchObject({ workspaceId: m.personal, role: "owner" });
      expect((await db.select().from(schema.documents).where(eq(schema.documents.id, doc.id))).length).toBe(1); // the business keeps its records
    });
    it("a member can leave, the owner cannot, and a stranger gets not_found", async () => {
      const { owner, ws, members } = await team(["accountant"]);
      expect(await leaveWorkspace(db, ws, owner.id)).toBe("owner");
      expect(await leaveWorkspace(db, ws, "stranger")).toBe("not_found");
      expect(await leaveWorkspace(db, ws, members[0].id)).toBe("ok");
      expect(await leaveWorkspace(db, ws, members[0].id)).toBe("not_found");
      expect((await listMyWorkspaces(db, members[0].id)).map((w) => w.id)).toEqual([members[0].personal]);
    });
    it("an owner with teammates is flagged (so deleting the account is refused), and one without is not", async () => {
      const solo = await team();
      const withTeam = await team(["member"]);
      expect(await hasOtherMembers(db, solo.ws)).toBe(false);
      expect(await hasOtherMembers(db, withTeam.ws)).toBe(true);
      await removeMember(db, withTeam.ws, { userId: withTeam.owner.id, role: "owner" }, withTeam.members[0].id);
      expect(await hasOtherMembers(db, withTeam.ws)).toBe(false);
    });
    it("a member deleting their own account leaves the workspace intact", async () => {
      const { ws, members } = await team(["member"]);
      await db.delete(schema.workspaces).where(eq(schema.workspaces.ownerUserId, members[0].id)); // what the delete hook does: their OWN workspaces only
      await db.delete(schema.user).where(eq(schema.user.id, members[0].id));
      expect((await listMembers(db, ws)).map((m) => m.role)).toEqual(["owner"]);
      expect((await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, ws))).length).toBe(1);
    });
    it("the member list puts the owner first and has no secrets in it", async () => {
      const { ws } = await team(["accountant", "member"]);
      const list = await listMembers(db, ws);
      expect(list.map((m) => m.role)).toEqual(["owner", "accountant", "member"]);
      expect(Object.keys(list[0]).sort()).toEqual(["email", "joinedAt", "name", "role", "userId"]);
    });
  });

  describe("which workspace and role a request gets", () => {
    it("with no cookie: the workspace they own; the role is read from the database every time", async () => {
      const { ws, members } = await team(["member"]);
      const m = members[0];
      expect(await withWorkspace({ id: m.id, name: m.name, email: m.email })).toMatchObject({ workspaceId: m.personal, role: "owner" });
      expect(await withWorkspace({ id: m.id, name: m.name, email: m.email }, ws)).toMatchObject({ workspaceId: ws, role: "member" });
    });
    it("a cookie for a workspace they are not in is ignored", async () => {
      const a = await team();
      const b = await team();
      expect(await withWorkspace({ id: a.owner.id, name: "x", email: "x@x.com" }, b.ws)).toMatchObject({ workspaceId: a.ws, role: "owner" });
      expect(await withWorkspace({ id: a.owner.id, name: "x", email: "x@x.com" }, "not-a-uuid")).toMatchObject({ workspaceId: a.ws });
    });
    it("the role comes from the selected workspace, not from another one", async () => {
      const a = await team(["accountant"]);
      const m = a.members[0];
      expect((await withWorkspace({ id: m.id, name: "", email: "" }, a.ws))?.role).toBe("accountant");
      expect((await withWorkspace({ id: m.id, name: "", email: "" }, m.personal))?.role).toBe("owner");
      expect((await listMyWorkspaces(db, m.id)).map((w) => [w.id, w.role])).toEqual([[m.personal, "owner"], [a.ws, "accountant"]]);
    });
    it("someone with no workspace at all gets nothing", async () => {
      await db.insert(schema.user).values({ id: "lonely", name: "L", email: "lonely@example.com", emailVerified: true });
      expect(await withWorkspace({ id: "lonely", name: "L", email: "lonely@example.com" })).toBeNull();
    });
    it("the cookie helper reads only a real id, and sets a safe cookie", () => {
      expect(workspaceFromCookieHeader(`a=b; ${WORKSPACE_COOKIE}=${UUID0}; c=d`)).toBe(UUID0);
      for (const bad of [null, "", `${WORKSPACE_COOKIE}=nope`, `${WORKSPACE_COOKIE}=${UUID0}x`, "other=" + UUID0]) expect(workspaceFromCookieHeader(bad as string | null)).toBeNull();
      const c = workspaceCookie(UUID0);
      expect(c).toContain("HttpOnly");
      expect(c).toContain("SameSite=Lax");
      expect(c).toContain("Path=/");
    });
  });

  describe("the routes, role by role", () => {
    const bodyFor: Record<string, unknown> = {};
    // Each call is made with an empty or junk body: an allowed role gets a 4xx about the BODY (never 403), a denied role gets 403.
    type Call = [string, () => Promise<Response>, WorkspaceRole[]];
    const calls: Call[] = [
      ["POST /api/expenses (write)", () => expensePost(j("POST", bodyFor)), ["owner", "admin", "member"]],
      ["DELETE /api/expenses/:id (delete)", () => expenseDelete(j("DELETE"), ctx({ id: UUID0 })), ["owner", "admin"]],
      ["POST /api/documents (write)", () => documentPost(j("POST", bodyFor)), ["owner", "admin", "member"]],
      ["DELETE /api/documents/:id (delete)", () => documentDelete(j("DELETE"), ctx({ id: UUID0 })), ["owner", "admin"]],
      ["PUT /api/documents/:id/status (write)", () => statusPut(j("PUT", bodyFor), ctx({ id: UUID0 })), ["owner", "admin", "member"]],
      ["POST /api/invoices/:id/payments (write)", () => paymentPost(j("POST", bodyFor), ctx({ id: UUID0 })), ["owner", "admin", "member"]],
      ["POST /api/clients (write)", () => clientsPost(j("POST", bodyFor)), ["owner", "admin", "member"]],
      ["DELETE /api/templates/:id (delete)", () => templateDelete(j("DELETE"), ctx({ id: UUID0 })), ["owner", "admin"]],
      ["POST /api/recurring (automation)", () => recurringPost(j("POST", bodyFor)), ["owner", "admin"]],
      ["PUT /api/settings/numbering (settings)", () => numberingPut(j("PUT", bodyFor)), ["owner", "admin"]],
      ["PUT /api/business/profile (settings)", () => profilePut(j("PUT", bodyFor)), ["owner", "admin"]],
      ["PUT /api/settings/gateway (gateway)", () => gatewayPut(j("PUT", bodyFor)), ["owner"]],
      ["PUT /api/settings/digest (digest)", () => digestPut(j("PUT", bodyFor)), ["owner"]],
      ["POST /api/billing/subscribe (billing)", () => subscribePost(j("POST", bodyFor)), ["owner"]],
      ["GET /api/account/export (data_export)", () => exportGet(j("GET")), ["owner"]],
      ["GET /api/reports/profit (view)", () => profitGet(j("GET")), ROLES],
      ["GET /api/reports/gst-register (view)", () => gstGet(j("GET")), ROLES],
      ["POST /api/team/invites (team)", () => inviteRoute(j("POST", bodyFor)), ["owner", "admin"]],
    ];
    for (const role of ROLES) {
      it(`${role}: allowed where the table says, 403 everywhere else`, async () => {
        const t = await team();
        asRole(t.ws, role, t.owner);
        for (const [label, call, allowed] of calls) {
          let status: number;
          try {
            status = (await call()).status;
          } catch {
            status = 500; // a crash on a junk body is not a permission answer
          }
          if (allowed.includes(role)) expect(status, `${role} ${label}`).not.toBe(403);
          else expect(status, `${role} ${label}`).toBe(403);
        }
      });
    }
    it("signed out is 401 before any role question", async () => {
      sess = null;
      for (const [label, call] of calls) expect((await call()).status, label).toBe(401);
    });
    it("a member can really create and edit, but cannot delete; the accountant can read reports and nothing else", async () => {
      const t = await team(["member", "accountant"]);
      const [member, acc] = t.members;
      asRole(t.ws, "member", member);
      const good = { spentOn: todayIst(), amount: "100", gst: "", category: "software", vendor: "V", vendorGstin: "", billNumber: "", method: "upi", note: "", clientId: "" };
      const created = await expensePost(j("POST", good));
      expect(created.status).toBe(201);
      const { id } = await created.json();
      expect((await expenseDelete(j("DELETE"), ctx({ id }))).status).toBe(403);
      expect((await db.select().from(schema.expenses).where(eq(schema.expenses.id, id))).length).toBe(1);
      asRole(t.ws, "accountant", acc);
      expect((await expensePost(j("POST", good))).status).toBe(403);
      expect((await profitGet(j("GET"))).status).toBe(200);
      asRole(t.ws, "admin", t.owner);
      expect((await expenseDelete(j("DELETE"), ctx({ id }))).status).toBe(200);
    });
    it("nobody reaches another workspace by being a member of one", async () => {
      const a = await team(["admin"]);
      const b = await team();
      const exp = await db.insert(schema.expenses).values({ workspaceId: b.ws, spentOn: todayIst(), amountMinor: 100n, category: "other", method: "upi" }).returning();
      asRole(a.ws, "admin", a.members[0]);
      expect((await expenseDelete(j("DELETE"), ctx({ id: exp[0].id }))).status).toBe(404);
      expect((await db.select().from(schema.expenses).where(eq(schema.expenses.id, exp[0].id))).length).toBe(1);
    });
  });

  describe("team routes", () => {
    it("invite: sends an email whose link joins, never stores the link, and escapes the inviter's name", async () => {
      const t = await team();
      const owner = { ...t.owner, name: '<b onclick="x">Evil</b> & Co' };
      asRole(t.ws, "owner", owner);
      const spy = vi.spyOn(console, "info").mockImplementation(() => {});
      const res = await inviteRoute(j("POST", { email: "Guest@Example.com", role: "accountant" }));
      expect(res.status).toBe(201);
      expect(await res.json()).toMatchObject({ emailSent: true });
      const printed = spy.mock.calls.map((c) => String(c[0])).join("\n");
      spy.mockRestore();
      expect(printed).toContain("guest@example.com");
      const token = /\/join\/([A-Za-z0-9_-]+)/.exec(printed)?.[1];
      expect(token).toBeTruthy();
      expect(await previewInvite(db, token!)).toMatchObject({ email: "guest@example.com", role: "accountant" });
      const all = JSON.stringify(await db.select().from(schema.workspaceInvites));
      expect(all).not.toContain(token!);
      const html = invitationEmail({ to: "a@b.com", workspaceName: "W<script>", inviterName: owner.name, roleLabel: "Member", url: "https://x/join/abc", days: 7 }).html;
      expect(html).not.toContain("<script>");
      expect(html).not.toContain('<b onclick="x">');
    });
    it("invite: with Resend set up it makes exactly one request, to the lowercased address, from the configured sender, with a link that joins", async () => {
      const t = await team();
      asRole(t.ws, "owner", t.owner);
      vi.stubEnv("RESEND_API_KEY", "re_SECRETKEY"); vi.stubEnv("EMAIL_FROM", "QuoteCraft <no-reply@example.com>");
      const f = vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => "" }); vi.stubGlobal("fetch", f);
      try {
        const res = await inviteRoute(j("POST", { email: "  Guest2@Example.COM ", role: "member" }));
        expect(res.status).toBe(201);
        expect(f).toHaveBeenCalledTimes(1);
        const body = JSON.parse(f.mock.calls[0][1].body);
        expect(body.to).toBe("guest2@example.com");
        expect(body.from).toBe("QuoteCraft <no-reply@example.com>");
        expect(body.subject).toContain("invited you to");
        expect(body.html).toContain("as Member");
        const token = /https:\/\/app\.example\.com\/join\/([A-Za-z0-9_-]+)/.exec(body.text)?.[1];
        expect(token).toBeTruthy();
        expect(await previewInvite(db, token!)).toMatchObject({ email: "guest2@example.com", role: "member" });
        expect(JSON.stringify(await res.clone().json())).not.toContain("re_SECRETKEY");
      } finally { vi.unstubAllEnvs(); vi.unstubAllGlobals(); }
    });
    it("invite: if the mail service refuses (for example an unverified domain), the invitation is kept and the owner gets the link, not a crash", async () => {
      const t = await team();
      asRole(t.ws, "owner", t.owner);
      vi.stubEnv("RESEND_API_KEY", "re_SECRETKEY"); vi.stubEnv("EMAIL_FROM", "x@unverified.example");
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 403, text: async () => '{"message":"domain is not verified"}' }));
      try {
        const res = await inviteRoute(j("POST", { email: "later@example.com", role: "accountant" }));
        expect(res.status).toBe(202);
        const data = await res.json();
        expect(data).toMatchObject({ emailSent: false });
        expect(data.error).toMatch(/could not be sent/);
        const token = /\/join\/([A-Za-z0-9_-]+)$/.exec(data.link)?.[1];
        expect(token).toBeTruthy();
        expect(JSON.stringify(data)).not.toContain("re_SECRETKEY");
        expect(JSON.stringify(data)).not.toContain("not verified"); // the provider's raw message stays on the server
        expect(await previewInvite(db, token!)).toMatchObject({ email: "later@example.com", role: "accountant" });
      } finally { vi.unstubAllEnvs(); vi.unstubAllGlobals(); }
    });
    it("invite: in Resend's test mode the owner is told why, and the reason is logged without the address or link", async () => {
      const t = await team();
      asRole(t.ws, "owner", t.owner);
      vi.stubEnv("RESEND_API_KEY", "re_SECRETKEY"); vi.stubEnv("EMAIL_FROM", "x@onboarding.example");
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 403, text: async () => '{"message":"You can only send testing emails to your own email address (me@x.com)."}' }));
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        const res = await inviteRoute(j("POST", { email: "someone@example.com", role: "member" }));
        expect(res.status).toBe(202);
        const data = await res.json();
        expect(data.error).toMatch(/test address.*your own address/);
        expect(data.link).toContain("/join/");
        const logged = warn.mock.calls.map((c) => String(c[0])).join("\n");
        expect(logged).toContain("team.invite_email_failed");
        expect(logged).not.toContain("someone@example.com");
        expect(logged).not.toContain("/join/");
        expect(logged).not.toContain("re_SECRETKEY");
      } finally { warn.mockRestore(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); }
    });
    it("invite: plain refusals for a member, a bad role, an existing member, and a full team", async () => {
      const t = await team(["member"]);
      asRole(t.ws, "member", t.members[0]);
      expect((await inviteRoute(j("POST", { email: "x@y.com", role: "member" }))).status).toBe(403);
      asRole(t.ws, "admin", t.owner);
      expect((await inviteRoute(j("POST", { email: "x@y.com", role: "owner" }))).status).toBe(422);
      expect((await inviteRoute(j("POST", { email: t.members[0].email, role: "member" }))).status).toBe(422);
      expect((await inviteRoute(j("POST", "not json"))).status).toBe(422);
      const full = await team(["member", "member", "member", "member"]);
      asRole(full.ws, "owner", full.owner);
      const res = await inviteRoute(j("POST", { email: "one-too-many@y.com", role: "member" }));
      expect(res.status).toBe(403);
      expect((await res.json()).error).toMatch(/up to 5/);
    });
    it("invite: an admin cannot invite an admin through the route either", async () => {
      const t = await team(["admin"]);
      asRole(t.ws, "admin", t.members[0]);
      expect((await inviteRoute(j("POST", { email: "x@y.com", role: "admin" }))).status).toBe(422);
      expect((await inviteRoute(j("POST", { email: "x@y.com", role: "member" }))).status).toBe(201);
    });
    it("cancel, change role and remove through the routes, with the right refusals", async () => {
      const t = await team(["member", "admin"]);
      const [member, admin] = t.members;
      asRole(t.ws, "admin", admin);
      expect((await roleRoute(j("PUT", { role: "accountant" }), ctx({ userId: member.id }))).status).toBe(200);
      expect((await roleRoute(j("PUT", { role: "admin" }), ctx({ userId: member.id }))).status).toBe(422);
      expect((await roleRoute(j("PUT", { role: "member" }), ctx({ userId: t.owner.id }))).status).toBe(403);
      expect((await roleRoute(j("PUT", { role: "member" }), ctx({ userId: admin.id }))).status).toBe(403);
      expect((await removeRoute(j("DELETE"), ctx({ userId: t.owner.id }))).status).toBe(403);
      expect((await removeRoute(j("DELETE"), ctx({ userId: "ghost" }))).status).toBe(404);
      expect((await removeRoute(j("DELETE"), ctx({ userId: member.id }))).status).toBe(200);
      asRole(t.ws, "member", member);
      expect((await removeRoute(j("DELETE"), ctx({ userId: admin.id }))).status).toBe(403);
      asRole(t.ws, "owner", t.owner);
      const inv = await createInvite(db, t.ws, { userId: t.owner.id, role: "owner" }, { email: "later@x.com", role: "member" });
      if (!inv.ok) throw new Error("invite");
      expect((await cancelRoute(j("DELETE"), ctx({ id: inv.id }))).status).toBe(200);
      expect((await cancelRoute(j("DELETE"), ctx({ id: inv.id }))).status).toBe(404);
      expect((await cancelRoute(j("DELETE"), ctx({ id: "nope" }))).status).toBe(404);
    });
    it("leave: any role but the owner", async () => {
      const t = await team(["accountant"]);
      asRole(t.ws, "owner", t.owner);
      expect((await leaveRoute(j("POST"))).status).toBe(409);
      asRole(t.ws, "accountant", t.members[0]);
      expect((await leaveRoute(j("POST"))).status).toBe(200);
      expect((await listMembers(db, t.ws)).length).toBe(1);
    });
    it("join: needs sign-in, the right email, a live link; sets the workspace cookie; and is rate limited", async () => {
      const t = await team();
      const p = await person();
      const inv = await createInvite(db, t.ws, { userId: t.owner.id, role: "owner" }, { email: p.email, role: "member" });
      if (!inv.ok) throw new Error("invite");
      who = null;
      expect((await joinRoute(j("POST", { token: inv.token }))).status).toBe(401);
      const stranger = await person();
      who = { id: stranger.id, name: stranger.name, email: stranger.email };
      const wrong = await joinRoute(j("POST", { token: inv.token }));
      expect(wrong.status).toBe(403);
      expect((await wrong.json()).error).toMatch(/different email/);
      who = { id: p.id, name: p.name, email: p.email };
      expect((await joinRoute(j("POST", { token: "garbage" }))).status).toBe(404);
      const ok = await joinRoute(j("POST", { token: inv.token }));
      expect(ok.status).toBe(200);
      expect(ok.headers.get("set-cookie")).toContain(`${WORKSPACE_COOKIE}=${t.ws}`);
      expect((await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.workspaceId, t.ws), eq(schema.auditLog.action, "team.join")))).length).toBe(1);
      expect((await joinRoute(j("POST", { token: inv.token }))).status).toBe(404); // used up
      // Guessing: after ten tries in five minutes the route says wait.
      const guesser = await person();
      who = { id: guesser.id, name: guesser.name, email: guesser.email };
      const codes: number[] = [];
      for (let i = 0; i < 12; i++) codes.push((await joinRoute(j("POST", { token: `guess${i}` }))).status);
      expect(codes.slice(0, 10).every((c) => c === 404)).toBe(true);
      expect(codes[11]).toBe(429);
    });
    it("switch: only to a workspace you are really in", async () => {
      const a = await team(["member"]);
      const other = await team();
      const m = a.members[0];
      who = { id: m.id, name: m.name, email: m.email };
      const ok = await switchRoute(j("POST", { workspaceId: a.ws }));
      expect(ok.status).toBe(200);
      expect(ok.headers.get("set-cookie")).toContain(a.ws);
      for (const id of [other.ws, UUID0, "nope", 5, null]) expect((await switchRoute(j("POST", { workspaceId: id }))).status, String(id)).toBe(403);
      who = null;
      expect((await switchRoute(j("POST", { workspaceId: a.ws }))).status).toBe(401);
    });
  });

  describe("shared business, shared numbers", () => {
    it("teammates issuing invoices at the same moment get unique, consecutive numbers", async () => {
      const t = await team(["member", "member"]);
      const people = [t.owner, ...t.members];
      const ids: string[] = [];
      for (let i = 0; i < 6; i++) {
        const p = prepareDocument({ type: "invoice", issueDate: todayIst(), dueDate: todayIst(), clientName: "Acme", title: `T${i}`, notes: "", form: { currency: "INR", lines: [{ id: "a", description: "Work", quantity: "1", unitPrice: "100" }], discountKind: "none", discountValue: "", taxKind: "none", gstRatePercent: "0" } });
        if (!p.ok) throw new Error(p.error);
        const r = await createDocument(db, t.ws, people[i % 3].id, p.doc);
        if (!r.ok) throw new Error("create");
        ids.push(r.id);
      }
      await Promise.all(ids.map((id) => changeDocumentStatus(db, t.ws, id, "sent")));
      const rows = await db.select({ number: schema.documents.number }).from(schema.documents).where(eq(schema.documents.workspaceId, t.ws));
      const seq = rows.map((r) => Number(/(\d+)$/.exec(r.number ?? "")?.[1])).sort((a, b) => a - b);
      expect(seq).toEqual([1, 2, 3, 4, 5, 6]);
      expect(new Set(rows.map((r) => r.number)).size).toBe(6);
    });
    it("every teammate sees the same documents, clients and expenses; the activity log says who did what", async () => {
      const t = await team(["member"]);
      const p = prepareDocument({ type: "quotation", issueDate: todayIst(), validUntil: todayIst(), clientName: "Acme", title: "Shared", notes: "", form: { currency: "INR", lines: [{ id: "a", description: "Work", quantity: "1", unitPrice: "100" }], discountKind: "none", discountValue: "", taxKind: "none", gstRatePercent: "0" } });
      if (!p.ok) throw new Error(p.error);
      const r = await createDocument(db, t.ws, t.owner.id, p.doc);
      if (!r.ok) throw new Error("create");
      const mine = await withWorkspace({ id: t.members[0].id, name: "", email: "" }, t.ws);
      expect(mine?.workspaceId).toBe(t.ws);
      const [row] = await db.select().from(schema.documents).where(and(eq(schema.documents.id, r.id), eq(schema.documents.workspaceId, mine!.workspaceId)));
      expect(row.title).toBe("Shared");
      expect(row.createdByUserId).toBe(t.owner.id);
    });
    it("the account export lists the team", async () => {
      const t = await team(["accountant"]);
      const out = await exportAccountData(db, t.ws, t.owner.id);
      expect((out.team as { role: string; email: string }[]).map((m) => m.role)).toEqual(["owner", "accountant"]);
      expect(JSON.stringify(out)).not.toContain("tokenHash");
    });
  });

  describe("screens (static render)", () => {
    const base = { workspaceName: "Acme Studio", myUserId: "u1", maxMembers: 5 };
    const people = [
      { userId: "u1", name: "Olive Owner", email: "olive@example.com", role: "owner" as const },
      { userId: "u2", name: "Adam Admin", email: "adam@example.com", role: "admin" as const },
      { userId: "u3", name: "Mia Member", email: "mia@example.com", role: "member" as const },
    ];
    const invites = [{ id: "i1", email: "wait@example.com", role: "accountant" as const, expiresLabel: "5 Jan 2027" }];
    it("the owner sees the invite form, every role option, role pickers and remove buttons", () => {
      const html = renderToStaticMarkup(createElement(TeamPanel, { ...base, myRole: "owner", members: people, invites, canManageTeam: true }));
      for (const text of ["Invite by email", "Send invitation", "Admin", "Member", "Accountant", "Role for Adam Admin", "Remove", "Waiting to accept", "wait@example.com", "Cancel invitation", "the owner"]) expect(html).toContain(text);
      expect(html).not.toContain("Leave this workspace");
      expect(html).not.toContain("Role for Olive Owner"); // the owner's own row is a label, not a picker
    });
    it("an admin cannot hand out the admin role and cannot manage another admin", () => {
      const html = renderToStaticMarkup(createElement(TeamPanel, { ...base, myUserId: "u2", myRole: "admin", members: people, invites: [], canManageTeam: true }));
      expect(html).toContain("Role for Mia Member");
      expect(html).not.toContain("Role for Olive Owner");
      expect(html).not.toContain("Role for Adam Admin");
      expect(html).not.toMatch(/<option value="admin"/);
      expect(html).toContain("Leave this workspace");
    });
    it("a member or accountant sees the team and a leave button, with no invite form and no pickers", () => {
      for (const role of ["member", "accountant"] as const) {
        const html = renderToStaticMarkup(createElement(TeamPanel, { ...base, myUserId: "u3", myRole: role, members: people, invites: [], canManageTeam: false }));
        expect(html).toContain("Olive Owner");
        expect(html).toContain("Leave this workspace");
        for (const gone of ["Invite by email", "Send invitation", "Role for", "Waiting to accept"]) expect(html, `${role} ${gone}`).not.toContain(gone);
      }
    });
    it("the not-allowed page names the role and offers a way back", () => {
      const html = renderToStaticMarkup(createElement(NotAllowed, { role: "accountant", what: "create invoices" }));
      expect(html).toContain("Not available for your role");
      expect(html).toContain("accountant");
      expect(html).toContain("/dashboard");
    });
    it("the document form is locked for view-only roles but keeps Download PDF and loses Save", () => {
      const saved = { issueDate: "2026-12-01", validUntil: "2026-12-31", clientId: null, clientName: "Acme", title: "T", notes: "", form: { currency: "INR", lines: [{ id: "a", description: "Work", quantity: "1", unitPrice: "100" }], discountKind: "none", discountValue: "", taxKind: "none", gstRatePercent: "0" } } as never;
      const common = { profileName: "Studio", documentId: "d1", number: "QUO-1", saved, clients: [], defaultDates: { issueDate: "2026-12-01", validUntil: "2026-12-31" } };
      const view = renderToStaticMarkup(createElement(QuotationBuilder, { ...common, viewOnly: true }));
      const edit = renderToStaticMarkup(createElement(QuotationBuilder, { ...common }));
      expect(view).toContain("<fieldset disabled");
      expect(view).toContain("Download PDF");
      expect(view).not.toContain("Save changes");
      expect(edit).not.toContain("<fieldset disabled");
      expect(edit).toContain("Save changes");
    });
    it("the expense and client forms lock and hide their buttons for view-only roles; delete is hidden without the delete permission", () => {
      const e = { initial: { ...emptyExpense("2026-12-01"), amount: "10" }, clients: [], today: "2026-12-01" };
      const lockedE = renderToStaticMarkup(createElement(ExpenseForm, { ...e, expenseId: "x", viewOnly: true }));
      expect(lockedE).toContain("<fieldset disabled");
      expect(lockedE).not.toContain("Save changes");
      expect(lockedE).not.toContain("Delete expense");
      const memberE = renderToStaticMarkup(createElement(ExpenseForm, { ...e, expenseId: "x", canDelete: false }));
      expect(memberE).toContain("Save changes");
      expect(memberE).not.toContain("Delete expense");
      const lockedC = renderToStaticMarkup(createElement(ClientForm, { clientId: "c", initial: emptyClient, viewOnly: true }));
      expect(lockedC).toContain("<fieldset disabled");
      expect(lockedC).not.toContain("Save changes");
      const memberC = renderToStaticMarkup(createElement(ClientForm, { clientId: "c", initial: emptyClient, canDelete: false }));
      expect(memberC).toContain("Save changes");
      expect(memberC).not.toContain("Delete client");
    });
    it("role names are what the screens say", () => {
      expect(Object.values(roleLabels)).toEqual(["Owner", "Admin", "Member", "Accountant"]);
    });
  });
});
