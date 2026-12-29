/**
 * Which workspace the person is working in, when they belong to more than one. The value is NOT trusted:
 * every request checks that the signed-in user really is a member of it, so a forged value does nothing.
 */
export const WORKSPACE_COOKIE = "qc_ws";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Reads the chosen workspace id from a Cookie header, or null. */
export function workspaceFromCookieHeader(header: string | null): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === WORKSPACE_COOKIE) {
      const value = v.join("=");
      return UUID.test(value) ? value : null;
    }
  }
  return null;
}

/** A Set-Cookie value that remembers the choice for a year. Not readable by scripts. */
export function workspaceCookie(workspaceId: string): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${WORKSPACE_COOKIE}=${workspaceId}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure}`;
}
