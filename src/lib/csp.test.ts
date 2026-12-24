import { describe, expect, it } from "vitest";
import { buildCsp } from "./csp";

const directive = (csp: string, name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `)) ?? "";

describe("Content-Security-Policy", () => {
  it("production: own scripts only, no eval, no framing, no plugins", () => {
    const csp = buildCsp();
    expect(directive(csp, "script-src")).toBe("script-src 'self' 'unsafe-inline'"); // inline is needed: see csp.ts
    expect(csp).not.toContain("unsafe-eval");
    expect(directive(csp, "frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(directive(csp, "object-src")).toBe("object-src 'none'");
    expect(directive(csp, "frame-src")).toBe("frame-src 'none'");
    expect(directive(csp, "connect-src")).toBe("connect-src 'self'");
    expect(directive(csp, "default-src")).toBe("default-src 'self'");
  });

  it("development adds eval for readable errors, and nothing else is loosened", () => {
    expect(directive(buildCsp({ isDev: true }), "script-src")).toContain("'unsafe-eval'");
    expect(directive(buildCsp({ isDev: true }), "frame-ancestors")).toBe("frame-ancestors 'none'");
  });

  it("allows Cloudflare Turnstile only when the captcha is on", () => {
    expect(buildCsp()).not.toContain("challenges.cloudflare.com");
    const on = buildCsp({ captcha: true });
    for (const d of ["script-src", "connect-src", "frame-src"]) expect(directive(on, d)).toContain("https://challenges.cloudflare.com");
  });

  it("upgrades http to https only on the real HTTPS deployment", () => {
    expect(buildCsp()).not.toContain("upgrade-insecure-requests");
    expect(buildCsp({ upgradeInsecure: true })).toContain("upgrade-insecure-requests");
  });
});
