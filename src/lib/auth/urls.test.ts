import { describe, expect, it } from "vitest";
import { resolveAppUrls } from "./urls";

describe("resolveAppUrls", () => {
  it("uses NEXT_PUBLIC_APP_URL locally, defaulting to localhost", () => {
    expect(resolveAppUrls({ NEXT_PUBLIC_APP_URL: "http://localhost:4000" }).baseURL).toBe("http://localhost:4000");
    expect(resolveAppUrls({}).baseURL).toBe("http://localhost:3000");
  });

  it("on Vercel production, ignores a wrong manual URL and uses the production domain", () => {
    const r = resolveAppUrls({
      VERCEL: "1",
      VERCEL_ENV: "production",
      NEXT_PUBLIC_APP_URL: "https://placeholder.vercel.app",
      VERCEL_PROJECT_PRODUCTION_URL: "quotecraft-ai.vercel.app",
      VERCEL_URL: "quotecraft-ai-abc123.vercel.app",
    });
    expect(r.baseURL).toBe("https://quotecraft-ai.vercel.app");
    expect(r.trustedOrigins).toContain("https://quotecraft-ai.vercel.app");
    expect(r.trustedOrigins).toContain("https://quotecraft-ai-abc123.vercel.app");
    expect(r.trustedOrigins).not.toContain("https://placeholder.vercel.app");
  });

  it("on a Vercel preview, uses that deployment's own address", () => {
    const r = resolveAppUrls({
      VERCEL: "1",
      VERCEL_ENV: "preview",
      VERCEL_PROJECT_PRODUCTION_URL: "quotecraft-ai.vercel.app",
      VERCEL_URL: "quotecraft-ai-git-feature-x.vercel.app",
    });
    expect(r.baseURL).toBe("https://quotecraft-ai-git-feature-x.vercel.app");
  });

  it("never trusts an origin it was not given", () => {
    const r = resolveAppUrls({ VERCEL: "1", VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "a.vercel.app" });
    expect(r.trustedOrigins).toEqual(["https://a.vercel.app"]);
  });
});
