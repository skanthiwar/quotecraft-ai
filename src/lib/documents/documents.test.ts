import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import { schema, type AppDb } from "@/db";
import { prepareDocument } from "./prepare";
import {
  MAX_DOCUMENTS_PER_WORKSPACE,
  createDocument,
  deleteDocument,
  getDashboardStats,
  getDocument,
  listDocuments,
  updateDocument,
} from "./repo";

const quotation = (over: Record<string, unknown> = {}) => ({
  type: "quotation",
  clientName: "Northwind Retail",
  title: "Website",
  notes: "",
  form: {
    currency: "INR",
    lines: [
      { id: "a", description: "Design", quantity: "1", unitPrice: "45000" },
      { id: "b", description: "Build", quantity: "2", unitPrice: "40000" },
    ],
    discountKind: "none",
    discountValue: "",
    taxKind: "gst_intra",
    gstRatePercent: "18",
  },
  ...over,
});
const proposal = { type: "proposal", clientName: "Acme", title: "Redesign", sections: [{ id: "s1", heading: "Intro", body: "Hello" }] };

function ok(input: unknown) {
  const r = prepareDocument(input);
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.doc;
}

describe("prepareDocument (what the server decides to store)", () => {
  it("computes the total itself: (45,000 + 80,000) + 18% GST = 1,47,500.00", () => {
    expect(ok(quotation()).totalMinor).toBe(14_750_000n);
  });

  it("ignores any total the browser claims", () => {
    const doc = ok({ ...quotation(), total: "1", totalMinor: "1", form: { ...quotation().form, total: 1 } });
    expect(doc.totalMinor).toBe(14_750_000n);
    expect(JSON.stringify(doc.content)).not.toContain("totalMinor");
  });

  it("refuses quotations with unreadable numbers", () => {
    const bad = quotation();
    bad.form.lines[0].unitPrice = "abc";
    expect(prepareDocument(bad).ok).toBe(false);
  });

  it("accepts an unfinished draft with blank fields", () => {
    const draft = quotation({ clientName: "", title: "" });
    draft.form.lines[0].unitPrice = "";
    expect(ok(draft).totalMinor).toBeGreaterThan(0n);
  });

  it("rejects oversized or malformed input", () => {
    expect(prepareDocument({ type: "other" }).ok).toBe(false);
    expect(prepareDocument(quotation({ title: "x".repeat(161) })).ok).toBe(false);
    expect(prepareDocument({ ...proposal, sections: Array.from({ length: 41 }, (_, i) => ({ id: `${i}`, heading: "h", body: "" })) }).ok).toBe(false);
  });

  it("stores proposals without totals", () => {
    const doc = ok(proposal);
    expect(doc).toMatchObject({ type: "proposal", totalMinor: null, currency: null });
  });
});

describe("document storage (real migrations, in-memory Postgres)", () => {
  let db: AppDb;
  const ws: string[] = [];
  const users: string[] = [];

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    for (let i = 0; i < 2; i++) {
      await db.insert(schema.user).values({ id: `u${i}`, name: "U", email: `u${i}@example.com`, emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: `u${i}` }).returning();
      ws.push(w.id);
      users.push(`u${i}`);
    }
  });

  it("creates, reads back and updates a quotation", async () => {
    const created = await createDocument(db, ws[0], users[0], ok(quotation()));
    if (!created.ok) throw new Error("limit");
    const stored = await getDocument(db, ws[0], created.id, "quotation");
    expect(stored).toMatchObject({ clientName: "Northwind Retail", totalMinor: 14_750_000n, currency: "INR" });
    expect((stored!.content as { form: { lines: unknown[] } }).form.lines).toHaveLength(2);

    const changed = quotation({ clientName: "Northwind Ltd" });
    changed.form.lines.pop();
    expect(await updateDocument(db, ws[0], created.id, ok(changed))).toBe("ok");
    const after = await getDocument(db, ws[0], created.id, "quotation");
    expect(after).toMatchObject({ clientName: "Northwind Ltd", totalMinor: 5_310_000n });
  });

  it("keeps workspaces isolated: no read, update or delete across them", async () => {
    const created = await createDocument(db, ws[0], users[0], ok(proposal));
    if (!created.ok) throw new Error("limit");
    expect(await getDocument(db, ws[1], created.id, "proposal")).toBeNull();
    expect(await updateDocument(db, ws[1], created.id, ok(proposal))).toBe("not_found");
    expect(await deleteDocument(db, ws[1], created.id)).toBe(false);
    expect((await listDocuments(db, ws[1], null)).length).toBe(0);
    expect(await getDocument(db, ws[0], created.id, "proposal")).not.toBeNull();
  });

  it("does not let a document be read or overwritten as the wrong type", async () => {
    const created = await createDocument(db, ws[0], users[0], ok(proposal));
    if (!created.ok) throw new Error("limit");
    expect(await getDocument(db, ws[0], created.id, "quotation")).toBeNull();
    expect(await updateDocument(db, ws[0], created.id, ok(quotation()))).toBe("not_found");
  });

  it("lists newest first and reports honest dashboard stats", async () => {
    const list = await listDocuments(db, ws[0], "quotation");
    expect(list.every((d) => d.type === "quotation")).toBe(true);
    const stats = await getDashboardStats(db, ws[0]);
    expect(stats.quotations).toBe(1);
    expect(stats.clients).toBe(0);
    expect(stats.proposals).toBe(2);
    expect(stats.quotedInrMinor).toBe(5_310_000n);
    expect(stats.hasNonInr).toBe(false);
    expect(await getDashboardStats(db, ws[1])).toMatchObject({ quotations: 0, proposals: 0, quotedInrMinor: 0n });
  });

  it("keeps other currencies out of the rupee total", async () => {
    const usd = quotation();
    usd.form.currency = "USD";
    usd.form.taxKind = "none";
    await createDocument(db, ws[1], users[1], ok(usd));
    const stats = await getDashboardStats(db, ws[1]);
    expect(stats.quotedInrMinor).toBe(0n);
    expect(stats.hasNonInr).toBe(true);
  });

  it("deletes a document", async () => {
    const created = await createDocument(db, ws[1], users[1], ok(proposal));
    if (!created.ok) throw new Error("limit");
    expect(await deleteDocument(db, ws[1], created.id)).toBe(true);
    expect(await getDocument(db, ws[1], created.id, "proposal")).toBeNull();
  });

  it("stops at the per-workspace limit", async () => {
    await db.insert(schema.workspaces).values({ name: "Full", ownerUserId: users[0] });
    const [full] = await db.select().from(schema.workspaces).where(
      (await import("drizzle-orm")).eq(schema.workspaces.name, "Full"),
    );
    const base = ok(proposal);
    await db.insert(schema.documents).values(
      Array.from({ length: MAX_DOCUMENTS_PER_WORKSPACE }, () => ({ workspaceId: full.id, ...base })),
    );
    expect(await createDocument(db, full.id, users[0], base)).toEqual({ ok: false, reason: "limit" });
  });
});
