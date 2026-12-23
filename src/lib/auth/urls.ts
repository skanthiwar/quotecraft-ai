/**
 * Works out the site's public address, and which origins may call the auth API.
 *
 * Better Auth rejects any sign-in whose browser "Origin" differs from the
 * address it was configured with ("Invalid origin", HTTP 403). A hand-typed
 * NEXT_PUBLIC_APP_URL is easy to get wrong on Vercel (placeholder left in,
 * preview vs production address, no redeploy), so ON VERCEL we derive the
 * address from Vercel's own system variables and ignore the manual one.
 * Locally we use NEXT_PUBLIC_APP_URL (default http://localhost:3000).
 */
type Env = Record<string, string | undefined>;

const https = (host: string) => `https://${host}`;

export function resolveAppUrls(env: Env): { baseURL: string; trustedOrigins: string[] } {
  if (env.VERCEL !== "1") {
    return { baseURL: env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000", trustedOrigins: [] };
  }

  // Production deployments live on the project's production domain;
  // preview deployments on their own unique address.
  const isProduction = env.VERCEL_ENV === "production";
  const primaryHost = isProduction ? env.VERCEL_PROJECT_PRODUCTION_URL : env.VERCEL_URL;
  const baseURL = primaryHost ? https(primaryHost) : (env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000");

  // Every address this same deployment can be reached on (all belong to our own project).
  const hosts = [env.VERCEL_PROJECT_PRODUCTION_URL, env.VERCEL_URL, env.VERCEL_BRANCH_URL];
  const trustedOrigins = [...new Set(hosts.filter((h): h is string => !!h).map(https))];

  return { baseURL, trustedOrigins };
}
