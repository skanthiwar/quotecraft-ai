import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

/**
 * FIRST line of defence only: it checks that a session cookie EXISTS (fast, no
 * database). A forged or expired cookie passes this check, which is why every
 * protected page and API route ALSO validates the session against the database
 * (see src/lib/auth/session.ts). Never rely on this file alone.
 *
 * It deliberately does NOT redirect signed-in-looking users away from /sign-in:
 * with an expired cookie that would loop forever (dashboard -> sign-in ->
 * dashboard...), because only the database knows the session is dead.
 */
export function proxy(request: NextRequest) {
  if (!getSessionCookie(request)) {
    const { pathname, search } = request.nextUrl;
    const url = new URL("/sign-in", request.url);
    url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/proposals/:path*",
    "/quotations/:path*",
    "/invoices/:path*",
    "/credit-notes/:path*",
    "/reports/:path*",
    "/clients/:path*",
    "/expenses/:path*",
    "/templates/:path*",
    "/search/:path*",
    "/settings/:path*",
  ],
};
