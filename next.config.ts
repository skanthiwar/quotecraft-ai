import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
