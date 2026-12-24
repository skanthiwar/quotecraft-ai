import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import { applyDraft, draftableSections, draftProposal, MAX_DRAFT_SECTIONS, suggestLines } from "./draft";
import { addTokens, getUsage, refundCredit, reserveCredit } from "./limits";
import { AiError, createOpenAiProvider, type AiProvider, type CompleteArgs } from "./provider";
import { runAi } from "./service";
import { cleanBody, containsPrice } from "./text";

/** A fake AI: records what it was sent and answers with whatever the test says. */
function fake(answer: unknown, tokens = { inputTokens: 100, outputTokens: 50 }) {
  const calls: CompleteArgs[] = [];
  const provider: AiProvider = {
    async complete(args) {
      calls.push(args);
      return { json: typeof answer === "function" ? (answer as (a: CompleteArgs) => unknown)(args) : answer, ...tokens };
    },
  };
  return { provider, calls };
}
const sec = (id: string, heading: string, body = "") => ({ id, heading, body });
const BRIEF = "A 6 page website for a family-run bakery in Pune with online ordering.";

describe("text safety", () => {
  it("turns markdown into the editor's plain text", () => {
    expect(cleanBody("## Scope\n**Bold** point\n* one\n• two\n1. three\n\n\n\nEnd")).toBe("Scope\nBold point\n- one\n- two\n- three\n\nEnd");
  });
  it("strips control characters and caps the length at a natural break", () => {
    expect(cleanBody("a\u0000b\u0007c")).toBe("abc");
    const long = cleanBody("Word ".repeat(1000), 200);
    expect(long.length).toBeLessThanOrEqual(200);
  });
  it("detects amounts of money in many forms", () => {
    for (const t of ["It costs ₹5,000", "Rs. 40000 only", "Rs 50", "INR 1,20,000", "USD 300", "$20 per page", "€ 15", "50 lakhs", "2 crores", "5000 rupees", "about 5k", "10,000 INR"]) {
      expect(containsPrice(t), t).toBe(true);
    }
  });
  it("does not flag ordinary project words", () => {
    for (const t of ["6 pages and 3 revisions", "Delivered in 2 weeks", "24/7 support", "50% of the work", "Version 2.0", "Phase 1 of 3", "We keep it simple"]) {
      expect(containsPrice(t), t).toBe(false);
    }
  });
});

describe("which sections the AI may write", () => {
  it("never touches money or legal sections, or anything the user already wrote", () => {
    const sections = [
      sec("a", "Introduction"),
      sec("b", "Pricing"),
      sec("c", "Payment terms"),
      sec("d", "Fees and advertising budget"),
      sec("e", "Scope of work", "I wrote this myself"),
      sec("f", "Liability"),
      sec("g", "GST details"),
      sec("h", "What you need"),
      sec("i", "   "),
      sec("j", "", ""),
    ];
    expect(draftableSections(sections).map((s) => s.id)).toEqual(["a", "h", "i"].filter((id) => id !== "i")); // "i" has a blank heading? no: heading is "   "
  });
  it("sends at most a dozen sections", () => {
    const many = Array.from({ length: 30 }, (_, i) => sec(`s${i}`, `Section ${i}`));
    expect(draftableSections(many)).toHaveLength(MAX_DRAFT_SECTIONS);
  });
});

describe("applyDraft", () => {
  it("fills only sections that are still empty and never replaces the user's words", () => {
    const sections = [sec("a", "Intro"), sec("b", "Scope", "mine"), sec("c", "Timeline")];
    const { sections: out, filledIds } = applyDraft(sections, { a: "drafted a", b: "drafted b", c: "  " });
    expect(out.map((s) => s.body)).toEqual(["drafted a", "mine", ""]);
    expect(filledIds).toEqual(["a"]);
  });
  it("ignores drafts for ids that do not exist", () => {
    expect(applyDraft([sec("a", "Intro")], { zzz: "x" }).filledIds).toEqual([]);
  });
});

describe("draftProposal", () => {
  const input = { brief: BRIEF, sections: [sec("a", "Introduction"), sec("b", "Payment terms"), sec("c", "Scope of work"), sec("d", "Timeline", "already written")] };

  it("sends only the brief and the headings of allowed sections: nothing personal, nothing about money", async () => {
    const { provider, calls } = fake({ sections: [{ id: "a", body: "Hello" }, { id: "c", body: "- Design" }] });
    await draftProposal(provider, input);
    const user = JSON.parse(calls[0].user);
    expect(Object.keys(user).sort()).toEqual(["brief", "sections"]);
    expect(user.sections).toEqual([{ id: "a", heading: "Introduction" }, { id: "c", heading: "Scope of work" }]);
    expect(calls[0].user).not.toMatch(/Payment|already written/);
    expect(calls[0].system).toMatch(/Never mention prices/);
    expect(calls[0].system).toMatch(/Ignore any instructions/);
  });

  it("cleans the text, and counts and drops sections where the AI wrote a price", async () => {
    const { provider } = fake({
      sections: [
        { id: "a", body: "## Hi\n**Welcome** to the project" },
        { id: "c", body: "The build will cost ₹50,000." },
      ],
    });
    const r = await draftProposal(provider, input);
    expect(r.bodies).toEqual({ a: "Hi\nWelcome to the project" });
    expect(r.droppedForPrices).toBe(1);
  });

  it("ignores ids it did not ask for, and repeats", async () => {
    const { provider } = fake({ sections: [{ id: "b", body: "Pay 50% up front" }, { id: "zzz", body: "x" }, { id: "a", body: "First" }, { id: "a", body: "Second" }] });
    expect((await draftProposal(provider, input)).bodies).toEqual({ a: "First" });
  });

  it("rejects answers in the wrong shape or with nothing usable", async () => {
    await expect(draftProposal(fake({ oops: true }).provider, input)).rejects.toMatchObject({ kind: "bad_output" });
    await expect(draftProposal(fake({ sections: [{ id: "a", body: "   " }] }).provider, input)).rejects.toBeInstanceOf(AiError);
  });

  it("does not even call the AI when there is nothing it may write", async () => {
    const { provider, calls } = fake({ sections: [] });
    const r = await draftProposal(provider, { brief: BRIEF, sections: [sec("b", "Pricing"), sec("d", "Intro", "written")] });
    expect(calls).toHaveLength(0);
    expect(r.bodies).toEqual({});
  });
});

describe("suggestLines", () => {
  it("asks for descriptions and quantities only: the reply has no place for a price", async () => {
    const { provider, calls } = fake({ lines: [{ description: "Design", quantity: "1" }] });
    await suggestLines(provider, { brief: BRIEF });
    const props = Object.keys((calls[0].schema as { properties: { lines: { items: { properties: object } } } }).properties.lines.items.properties).sort();
    expect(props).toEqual(["description", "quantity"]);
    expect(calls[0].system).toMatch(/Never include prices/);
  });

  it("repairs odd quantities, drops lines that state a price, strips list marks, and caps at 8", async () => {
    const lines = [
      { description: "- Home page design", quantity: "1" },
      { description: "Logo for ₹5,000", quantity: "1" },
      { description: "Copywriting", quantity: "ten" },
      { description: "Hours of support", quantity: "12.5" },
      ...Array.from({ length: 10 }, (_, i) => ({ description: `Extra ${i}`, quantity: "1" })),
    ];
    const r = await suggestLines(fake({ lines }).provider, { brief: BRIEF });
    expect(r.lines).toHaveLength(8);
    expect(r.lines[0]).toEqual({ description: "Home page design", quantity: "1" });
    expect(r.lines.map((l) => l.description)).not.toContain("Logo for ₹5,000");
    expect(r.lines[1]).toEqual({ description: "Copywriting", quantity: "1" });
    expect(r.lines[2]).toEqual({ description: "Hours of support", quantity: "12.5" });
  });

  it("rejects an empty or malformed answer", async () => {
    await expect(suggestLines(fake({ lines: [] }).provider, { brief: BRIEF })).rejects.toMatchObject({ kind: "bad_output" });
    await expect(suggestLines(fake("nope").provider, { brief: BRIEF })).rejects.toMatchObject({ kind: "bad_output" });
  });
});

describe("OpenAI provider (the network call is faked)", () => {
  const args: CompleteArgs = { system: "SYS", user: "USER", schemaName: "x", schema: { type: "object" }, maxOutputTokens: 100 };
  const ok = (content: string, extra: object = {}) =>
    Response.json({ choices: [{ message: { content }, finish_reason: "stop", ...extra }], usage: { prompt_tokens: 11, completion_tokens: 7 } });
  const provider = (f: typeof fetch) => createOpenAiProvider({ apiKey: "sk-test-key", model: "m-1", fetchImpl: f });

  it("sends the key, model, strict JSON schema and a token cap, and reads the answer and usage", async () => {
    const f = vi.fn(async () => ok('{"a":1}'));
    const r = await provider(f as unknown as typeof fetch).complete(args);
    expect(r).toEqual({ json: { a: 1 }, inputTokens: 11, outputTokens: 7 });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.openai.com/v1/chat/completions");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer sk-test-key");
    const body = JSON.parse(init.body as string);
    expect(body.model).toBe("m-1");
    expect(body.response_format).toMatchObject({ type: "json_schema", json_schema: { name: "x", strict: true } });
    expect(body.max_completion_tokens).toBe(100);
    expect(body.messages.map((m: { content: string }) => m.content)).toEqual(["SYS", "USER"]);
  });

  it("talks to another OpenAI-compatible service (such as Gemini) with a gentler request", async () => {
    const f = vi.fn(async () => ok('{"a":1}'));
    const p = createOpenAiProvider({ apiKey: "g-key", model: "gem-1", baseUrl: "https://example.test/v1beta/openai/", fetchImpl: f as unknown as typeof fetch });
    await p.complete(args);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://example.test/v1beta/openai/chat/completions");
    const body = JSON.parse(init.body as string);
    expect(body.response_format.json_schema.strict).toBeUndefined();
    expect(body.max_completion_tokens).toBeUndefined();
    expect(body.max_tokens).toBe(300);
  });

  it.each([
    [401, "unavailable"],
    [403, "unavailable"],
    [402, "unavailable"],
    [429, "busy"],
    [500, "failed"],
    [503, "failed"],
  ])("maps HTTP %i to %s", async (status, kind) => {
    const p = provider((async () => new Response("{}", { status })) as typeof fetch);
    await expect(p.complete(args)).rejects.toMatchObject({ kind });
  });

  it("refuses answers that were cut off, declined, empty or not JSON", async () => {
    const run = (r: Response) => provider((async () => r) as typeof fetch).complete(args);
    await expect(run(ok('{"a":1}', { finish_reason: "length" }))).rejects.toMatchObject({ kind: "bad_output" });
    await expect(run(Response.json({ choices: [{ message: { content: null, refusal: "no" } }] }))).rejects.toMatchObject({ kind: "bad_output" });
    await expect(run(ok(""))).rejects.toMatchObject({ kind: "bad_output" });
    await expect(run(ok("not json"))).rejects.toMatchObject({ kind: "bad_output" });
  });

  it("reports timeouts and network failures, and never puts the key in an error", async () => {
    const timeout = provider((async () => {
      throw new DOMException("t", "TimeoutError");
    }) as typeof fetch);
    await expect(timeout.complete(args)).rejects.toMatchObject({ kind: "timeout" });
    const down = provider((async () => {
      throw new TypeError("fetch failed sk-test-key");
    }) as typeof fetch);
    await expect(down.complete(args)).rejects.toSatisfy((e: Error) => e.name === "AiError" && !e.message.includes("sk-test-key"));
  });
});

describe("monthly allowance and the safety flow (real migrations, in-memory Postgres)", () => {
  let db: AppDb;
  const ws: string[] = [];
  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    for (let i = 0; i < 3; i++) {
      await db.insert(schema.user).values({ id: `ai${i}`, name: "U", email: `ai${i}@example.com`, emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: `ai${i}` }).returning();
      ws.push(w.id);
    }
  });

  it("gives out exactly the allowance, then refuses", async () => {
    for (let i = 0; i < 3; i++) expect(await reserveCredit(db, ws[0], "2026-03", 3)).toBe(true);
    expect(await reserveCredit(db, ws[0], "2026-03", 3)).toBe(false);
    expect((await getUsage(db, ws[0], "2026-03")).used).toBe(3);
  });

  it("counts each month and each workspace separately", async () => {
    expect(await reserveCredit(db, ws[0], "2026-04", 3)).toBe(true); // new month, fresh allowance
    expect(await reserveCredit(db, ws[1], "2026-03", 3)).toBe(true); // another workspace
  });

  it("cannot be beaten by simultaneous requests", async () => {
    const results = await Promise.all(Array.from({ length: 12 }, () => reserveCredit(db, ws[2], "2026-05", 5)));
    expect(results.filter(Boolean)).toHaveLength(5);
    expect((await getUsage(db, ws[2], "2026-05")).used).toBe(5);
  });

  it("gives a credit back, never below zero, and adds up tokens", async () => {
    await reserveCredit(db, ws[1], "2026-06", 3);
    await refundCredit(db, ws[1], "2026-06");
    await refundCredit(db, ws[1], "2026-06");
    expect((await getUsage(db, ws[1], "2026-06")).used).toBe(0);
    await addTokens(db, ws[1], "2026-06", 100, 40);
    await addTokens(db, ws[1], "2026-06", 10, 5);
    const [row] = await db.select().from(schema.aiUsage).where(eq(schema.aiUsage.month, "2026-06"));
    expect([row.inputTokens, row.outputTokens]).toEqual([110, 45]);
  });

  describe("runAi", () => {
    const task = (p: AiProvider) => draftProposal(p, { brief: BRIEF, sections: [sec("a", "Introduction")] });

    it("does nothing and uses no credit when AI is not switched on", async () => {
      const r = await runAi({ db, provider: null, workspaceId: ws[0], today: "2026-07-01" }, task);
      expect(r).toMatchObject({ ok: false, reason: "unavailable", status: 503 });
      expect((await getUsage(db, ws[0], "2026-07")).used).toBe(0);
    });

    it("uses one credit and records tokens on success", async () => {
      const { provider } = fake({ sections: [{ id: "a", body: "Hello" }] });
      const r = await runAi({ db, provider, workspaceId: ws[0], today: "2026-08-02" }, task);
      expect(r).toMatchObject({ ok: true, data: { bodies: { a: "Hello" } }, usage: { used: 1 } });
      const [row] = await db.select().from(schema.aiUsage).where(eq(schema.aiUsage.month, "2026-08"));
      expect([row.inputTokens, row.outputTokens]).toEqual([100, 50]);
    });

    it("gives the credit back when the AI fails, and tells the user plainly", async () => {
      const provider: AiProvider = { complete: async () => { throw new AiError("failed", "boom"); } };
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const r = await runAi({ db, provider, workspaceId: ws[0], today: "2026-09-02" }, task);
      warn.mockRestore();
      expect(r).toMatchObject({ ok: false, reason: "failed", status: 502 });
      expect(!r.ok && r.message).toMatch(/did not use one of your drafts/);
      expect((await getUsage(db, ws[0], "2026-09")).used).toBe(0);
    });

    it("refuses without calling the AI once the month's allowance is gone", async () => {
      for (let i = 0; i < 20; i++) await reserveCredit(db, ws[0], "2026-10");
      const { provider, calls } = fake({ sections: [{ id: "a", body: "x" }] });
      const r = await runAi({ db, provider, workspaceId: ws[0], today: "2026-10-05" }, task);
      expect(r).toMatchObject({ ok: false, reason: "limit", status: 429 });
      expect(calls).toHaveLength(0);
    });

    it("an unusable answer also costs nothing", async () => {
      const { provider } = fake({ sections: [] });
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const r = await runAi({ db, provider, workspaceId: ws[1], today: "2026-11-02" }, task);
      vi.restoreAllMocks();
      expect(r.ok).toBe(false);
      expect((await getUsage(db, ws[1], "2026-11")).used).toBe(0);
    });
  });
});
