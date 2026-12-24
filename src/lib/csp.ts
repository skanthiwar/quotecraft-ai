/**
 * The Content-Security-Policy sent with every response.
 *
 * What it blocks: scripts or styles loaded from any other website, plugins (object-src), a rewritten
 * <base> tag, forms posting to other sites, the app being framed by another site, mixed http/https
 * content, and (in production) eval().
 *
 * What it does NOT block: inline scripts ('unsafe-inline' in script-src). Next.js writes about 25 small
 * inline scripts into every page to start React. Tested on a real build: `script-src 'self'` (even with
 * experimental SRI) stops the app from starting at all. The only strict fix is a per-request nonce, which
 * forces every page to render on each request and is incompatible with cacheComponents, so it is not worth
 * it. Our own code contains no innerHTML, eval or dangerouslySetInnerHTML, and React escapes everything
 * it renders, so the practical cross-site-scripting risk is low. See docs/decision-log.md.
 *
 * `style-src 'unsafe-inline'` is needed because React writes style="..." attributes.
 * In development React also needs 'unsafe-eval' for readable error stacks.
 */
export function buildCsp({
  isDev = false,
  captcha = false,
  upgradeInsecure = false,
}: { isDev?: boolean; captcha?: boolean; upgradeInsecure?: boolean } = {}): string {
  const turnstile = "https://challenges.cloudflare.com";
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", ...(isDev ? ["'unsafe-eval'"] : []), ...(captcha ? [turnstile] : [])],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:"],
    "font-src": ["'self'", "data:"],
    "connect-src": ["'self'", ...(captcha ? [turnstile] : [])],
    "frame-src": captcha ? [turnstile] : ["'none'"],
    "worker-src": ["'self'", "blob:"],
    "manifest-src": ["'self'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  const parts = Object.entries(directives).map(([k, v]) => `${k} ${v.join(" ")}`);
  // Only on the real HTTPS deployment: on a local http:// server it would break links.
  if (upgradeInsecure) parts.push("upgrade-insecure-requests");
  return parts.join("; ");
}
