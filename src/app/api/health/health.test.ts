import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: async () => {} }));
const execute = vi.fn();
vi.mock("@/db", () => ({ getDb: () => ({ execute }) }));

afterEach(() => vi.clearAllMocks());

describe("GET /api/health", () => {
  it("answers 200 when the database answers", async () => {
    execute.mockResolvedValue([{ "?column?": 1 }]);
    const { GET } = await import("./route");
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "ok", db: "ok" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("answers 503, and reveals no detail, when the database is down", async () => {
    execute.mockRejectedValue(new Error("connect ECONNREFUSED postgres://user:secret@host/db"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { GET } = await import("./route");
    const res = await GET();
    expect(res.status).toBe(503);
    const body = JSON.stringify(await res.json());
    expect(body).toBe('{"status":"down","db":"down"}');
    expect(body).not.toMatch(/secret|postgres/);
    expect(spy).toHaveBeenCalled(); // but it IS logged for you
    spy.mockRestore();
  });
});
