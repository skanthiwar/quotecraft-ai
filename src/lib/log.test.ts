import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequestError } from "../instrumentation";
import { logEvent } from "./log";

afterEach(() => vi.restoreAllMocks());

describe("structured logging", () => {
  it("writes one JSON line per event, at the right level", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    logEvent("warn", "rate_limit.blocked", { bucket: "pdf" });
    const line = JSON.parse(warn.mock.calls[0][0] as string);
    expect(line).toMatchObject({ level: "warn", event: "rate_limit.blocked", bucket: "pdf" });
    expect(typeof line.time).toBe("string");
  });

  it("reports server errors with where they happened, but no query string, headers or body", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const boom = Object.assign(new Error("kaboom"), { digest: "abc123" });
    await onRequestError(
      boom,
      { path: "/reset-password?token=SECRET-TOKEN", method: "GET", headers: { cookie: "session=SECRET-COOKIE" } },
      { routerKind: "App Router", routePath: "/reset-password", routeType: "render", renderSource: "react-server-components", revalidateReason: undefined },
    );
    const raw = err.mock.calls[0][0] as string;
    const line = JSON.parse(raw);
    expect(line).toMatchObject({ level: "error", event: "request.failed", message: "kaboom", digest: "abc123", path: "/reset-password", method: "GET" });
    expect(raw).not.toMatch(/SECRET/);
  });
});
