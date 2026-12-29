import type { NextConfig } from "next";
import { buildCsp } from "./src/lib/csp";

/**
 * Headers sent with every response.
 * - nosniff: browsers must trust our content types (matters for the logo we serve).
 * - frame-ancestors / X-Frame-Options: nobody can put the app inside another site's page (clickjacking).
 * - base-uri, form-action, object-src: close off common injection tricks.
 * - HSTS: browsers keep using HTTPS once they have seen the site over HTTPS.
 * The Content-Security-Policy is built in src/lib/csp.ts (it explains what it does and does not block).
 */
export const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  {
    key: "Content-Security-Policy",
    value: buildCsp({ isDev: process.env.NODE_ENV === "development", captcha: Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY),
      upgradeInsecure: Boolean(process.env.VERCEL),
    }),
  },
];

const nextConfig: NextConfig = {
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // The service worker file must never come from a cache, so a faulty worker can be replaced at once.
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        ],
      },
    ];
  },
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // The PDF route reads font files from disk at runtime. Without this, Vercel's
  // build would not copy them into the deployed function and PDFs would fail
  // in production even though they work locally.
  outputFileTracingIncludes: {
    "/api/quotations/pdf": ["./src/assets/fonts/**/*"],
    "/api/proposals/pdf": ["./src/assets/fonts/**/*"],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
