import { getSessionCookie } from "better-auth/cookies";
import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb, schema } from "@/db";
import { getAuth } from "./auth";

export interface AppSession {
  user: { id: string; name: string; email: string };
  workspaceId: string;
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
  return withWorkspace(result.user);
});

/** Same, for API routes, where we have the Request object. */
export async function getSessionFromRequest(request: Request): Promise<AppSession | null> {
  // No session cookie at all: reject immediately, without touching the database.
  if (!getSessionCookie(request)) return null;
  const result = await getAuth().api.getSession({ headers: request.headers });
  if (!result) return null;
  return withWorkspace(result.user);
}

async function withWorkspace(user: { id: string; name: string; email: string }): Promise<AppSession | null> {
  const [membership] = await getDb()
    .select({ workspaceId: schema.workspaceMembers.workspaceId })
    .from(schema.workspaceMembers)
    .where(eq(schema.workspaceMembers.userId, user.id))
    .limit(1);
  if (!membership) return null; // a user without a workspace must not get in
  return { user: { id: user.id, name: user.name, email: user.email }, workspaceId: membership.workspaceId };
}

/** For pages: redirects to sign-in when nobody is signed in. */
export async function requireSession(): Promise<AppSession> {
  const session = await getSession();
  if (!session) redirect("/sign-in");
  return session;
}

/** For API routes: a ready-made 401 response when nobody is signed in. */
export const unauthorized = () => Response.json({ error: "Your session has ended. Please sign in again." }, { status: 401 });
