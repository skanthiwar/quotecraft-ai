import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import { schema, type AppDb } from "@/db";
import { prepareDocument } from "@/lib/documents/prepare";
import { createDocument } from "@/lib/documents/repo";
import { computeQuoteForm } from "@/lib/quotation/compute-form";
import { cleanQuery, likePattern, searchWorkspace } from "./search";

const quotation = (clientName: string, title: string) => ({
  type: "quotation",
  clientName,
  title,
  notes: "",
  form: {
    currency: "INR",
    lines: [{ id: "a", description: "Design", quantity: "1", unitPrice: "1000" }],
    discountKind: "none",
    discountValue: "",
    taxKind: "none",
    gstRatePercent: "18",
  },
});

describe("search (real migrations, in-memory Postgres)", () => {
  let db: AppDb;
  const ws: string[] = [];
  const users: string[] = [];

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    for (let i = 0; i < 2; i++) {
      await db.insert(schema.user).values({ id: `q${i}`, name: "U", email: `q${i}@example.com`, emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: `q${i}` }).returning();
      ws.push(w.id);
      users.push(`q${i}`);
    }
    const make = async (w: number, client: string, title: string) => {
      const p = prepareDocument(quotation(client, title));
      if (!p.ok) throw new Error("bad");
      await createDocument(db, ws[w], users[w], p.doc);
    };
    await make(0, "Northwind Retail", "Website redesign");
    await make(0, "Acme Corp", "100% rebrand");
    await make(0, "Acme Corp", "Logo_pack");
    await make(1, "Northwind Secret", "Other workspace");
    await db.insert(schema.clients).values({ workspaceId: ws[0], name: "Northwind Retail", email: "buyer@northwind.test", city: "Pune" });
    await db.insert(schema.clients).values({ workspaceId: ws[1], name: "Northwind Secret" });
  });

  it("finds documents and clients, ignoring case", async () => {
    const r = await searchWorkspace(db, ws[0], "northwind");
    expect(r.documents.map((d) => d.clientName)).toEqual(["Northwind Retail"]);
    expect(r.clients.map((c) => c.name)).toEqual(["Northwind Retail"]);
  });

  it("never returns another workspace's documents or clients", async () => {
    const r = await searchWorkspace(db, ws[0], "secret");
    expect(r.documents).toHaveLength(0);
    expect(r.clients).toHaveLength(0);
  });

  it("finds by quotation number and by client email or city", async () => {
    expect((await searchWorkspace(db, ws[0], "QT-")).documents.length).toBe(3);
    expect((await searchWorkspace(db, ws[0], "pune")).clients).toHaveLength(1);
    expect((await searchWorkspace(db, ws[0], "buyer@")).clients).toHaveLength(1);
  });

  it("treats % and _ as plain characters", async () => {
    expect((await searchWorkspace(db, ws[0], "%")).documents.map((d) => d.title)).toEqual(["100% rebrand"]);
    expect((await searchWorkspace(db, ws[0], "_")).documents.map((d) => d.title)).toEqual(["Logo_pack"]);
  });

  it("returns nothing for an empty query", async () => {
    expect(await searchWorkspace(db, ws[0], "   ")).toEqual({ documents: [], clients: [] });
  });
});

describe("search helpers", () => {
  it("escapes pattern characters and trims and caps the query", () => {
    expect(likePattern("50%_a\\")).toBe("%50\\%\\_a\\\\%");
    expect(cleanQuery("  hi  ")).toBe("hi");
    expect(cleanQuery("x".repeat(500)).length).toBe(80);
    expect(cleanQuery(["a"])).toBe("");
  });
});

describe("plain-language amount errors", () => {
  const form = (unitPrice: string, quantity = "1") => ({
    currency: "INR" as const,
    lines: [{ id: "a", description: "x", quantity, unitPrice }],
    discountKind: "none" as const,
    discountValue: "",
    taxKind: "none" as const,
    gstRatePercent: "18",
  });
  it("explains commas and symbols in plain words", () => {
    const out = computeQuoteForm(form("4,500"));
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.errors.lines.a.unitPrice).toBe("Use numbers only, with no commas or symbols. For example 4500 or 4500.50.");
  });
  it("explains too many decimals", () => {
    const out = computeQuoteForm(form("10", "1.2345"));
    if (out.ok) throw new Error("expected error");
    expect(out.errors.lines.a.quantity).toBe("Use at most 3 decimal places.");
  });
});
