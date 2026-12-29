import { getSessionCookie } from "better-auth/cookies";
import { asc, desc, eq, sql } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb, schema } from "@/db";
import type { WorkspaceRole } from "@/db/schema/workspace";
import { getAuth } from "./auth";
import { WORKSPACE_COOKIE, workspaceFromCookieHeader } from "./workspace-cookie";

export interface AppSession {
  user: { id: string; name: string; email: string };
  workspaceId: string;
  /** The person's role in THIS workspace. Every permission check reads it. */
  role: WorkspaceRole;
}

/**
 * Resolves the signed-in user AND their workspace from the real session in the
 * database (not just the cookie). Wrapped in React's cache() so one request
 * asks the database once, however many components call it.
 */
export const getSession = cache(async (): Promise<AppSession | null> => {
  // IMPORTANT: read headers() FIRST. It marks this work as request-time, so
  // `next build` skips it instead of trying to start auth without secrets.
  const requestHeaders = await headers();
  const result = await getAuth().api.getSession({ headers: requestHeaders });
  if (!result) return null;
  const chosen = (await cookies()).get(WORKSPACE_COOKIE)?.value ?? null;
  return withWorkspace(result.user, chosen && workspaceFromCookieHeader(`${WORKSPACE_COOKIE}=${chosen}`));
});

/** Same, for API routes, where we have the Request object. */
export async function getSessionFromRequest(request: Request): Promise<AppSession | null> {
  // No session cookie at all: reject immediately, without touching the database.
  if (!getSessionCookie(request)) return null;
  const result = await getAuth().api.getSession({ headers: request.headers });
  if (!result) return null;
  return withWorkspace(result.user, workspaceFromCookieHeader(request.headers.get("cookie")));
}

/** Just the signed-in person for a page (reads the request headers). No workspace needed: used by the invitation page. */
export async function getUserFromRequestHeaders(): Promise<{ id: string; name: string; email: string } | null> {
  const requestHeaders = await headers();
  const result = await getAuth().api.getSession({ headers: requestHeaders });
  return result ? { id: result.user.id, name: result.user.name, email: result.user.email } : null;
}

/**
 * Just the signed-in person, with no workspace. Only for the few routes that happen BEFORE someone is in a workspace
 * (accepting an invitation) or that choose between workspaces (switching). Everything else uses getSessionFromRequest.
 */
export async function getUserFromRequest(request: Request): Promise<{ id: string; name: string; email: string } | null> {
  if (!getSessionCookie(request)) return null;
  const result = await getAuth().api.getSession({ headers: request.headers });
  return result ? { id: result.user.id, name: result.user.name, email: result.user.email } : null;
}

/**
 * Picks the workspace and the person's role in it. The chosen workspace (a cookie) is only used if the user
 * is really a member of it; otherwise the workspace they own, then the oldest one. Membership is read from the
 * database on every request, so removing someone takes effect immediately.
 */
export async function withWorkspace(user: { id: string; name: string; email: string }, chosen?: string | null): Promise<AppSession | null> {
  const memberships = await getDb()
    .select({ workspaceId: schema.workspaceMembers.workspaceId, role: schema.workspaceMembers.role })
    .from(schema.workspaceMembers)
    .where(eq(schema.workspaceMembers.userId, user.id))
    .orderBy(desc(sql`${schema.workspaceMembers.role} = 'owner'`), asc(schema.workspaceMembers.createdAt));
  const picked = (chosen && memberships.find((m) => m.workspaceId === chosen)) || memberships[0];
  if (!picked) return null; // a user without a workspace must not get in
  return { user: { id: user.id, name: user.name, email: user.email }, workspaceId: picked.workspaceId, role: picked.role };
}

/** For pages: redirects to sign-in when nobody is signed in. */
export async function requireSession(): Promise<AppSession> {
  const session = await getSession();
  if (!session) redirect("/sign-in");
  return session;
}

/** For API routes: a ready-made 401 response when nobody is signed in. */
export const unauthorized = () => Response.json({ error: "Your session has ended. Please sign in again." }, { status: 401 });
