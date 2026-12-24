import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import { schema, type AppDb } from "@/db";
import { todayIst, yearOf } from "@/lib/dates";
import { prepareDocument } from "./prepare";
import {
  MAX_DOCUMENTS_PER_WORKSPACE,
  createDocument,
  deleteDocument,
  getDashboardStats,
  getDocument,
  listDocuments,
  setDocumentStatus,
  updateDocument,
} from "./repo";
import { displayStatus, winRatePercent } from "./status";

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

  it("saves per-line GST rates and HSN codes, and computes the total from them", () => {
    const q = quotation();
    // 45,000 at 5% + 80,000 at the document's 18%
    q.form.lines[0] = { ...q.form.lines[0], hsn: "998314", taxRate: "5" } as (typeof q.form.lines)[number];
    const doc = ok(q);
    expect(doc.totalMinor).toBe(4_500_000n + 225_000n + 8_000_000n + 1_440_000n);
    expect(JSON.stringify(doc.content)).toContain("998314");
  });

  it("refuses a bad HSN code or line rate", () => {
    for (const bad of [{ hsn: "12" }, { hsn: "abcd" }, { taxRate: "x" }, { taxRate: "101" }]) {
      const q = quotation();
      q.form.lines[0] = { ...q.form.lines[0], ...bad } as (typeof q.form.lines)[number];
      expect(prepareDocument(q).ok, JSON.stringify(bad)).toBe(false);
    }
  });

  it("ignores line rates when the document has no tax", () => {
    const q = quotation();
    q.form.taxKind = "none";
    q.form.lines[0] = { ...q.form.lines[0], taxRate: "5" } as (typeof q.form.lines)[number];
    expect(ok(q).totalMinor).toBe(12_500_000n);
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

describe("quotation dates", () => {
  it("accepts a valid range, an open-ended quotation and missing dates (older clients)", () => {
    expect(prepareDocument(quotation({ issueDate: "2026-01-05", validUntil: "2026-02-04" })).ok).toBe(true);
    expect(prepareDocument(quotation({ issueDate: "2026-01-05", validUntil: null })).ok).toBe(true);
    expect(prepareDocument(quotation()).ok).toBe(true);
  });
  it("rejects an expiry before the issue date and impossible dates", () => {
    expect(prepareDocument(quotation({ issueDate: "2026-02-05", validUntil: "2026-02-04" })).ok).toBe(false);
    expect(prepareDocument(quotation({ issueDate: "2026-02-30" })).ok).toBe(false);
    expect(prepareDocument(quotation({ issueDate: "tomorrow" })).ok).toBe(false);
  });
  it("stores the dates with the quotation", () => {
    const doc = ok(quotation({ issueDate: "2026-01-05", validUntil: "2026-02-04" }));
    expect(doc.content).toMatchObject({ issueDate: "2026-01-05", validUntil: "2026-02-04" });
  });
});

describe("quotation numbers (real migrations, in-memory Postgres)", () => {
  let db: AppDb;
  const ws: string[] = [];
  const users: string[] = [];
  const year = yearOf(todayIst());

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    for (let i = 0; i < 2; i++) {
      await db.insert(schema.user).values({ id: `n${i}`, name: "U", email: `n${i}@example.com`, emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: `n${i}` }).returning();
      ws.push(w.id);
      users.push(`n${i}`);
    }
  });

  const create = async (w: number, input: unknown) => {
    const r = await createDocument(db, ws[w], users[w], ok(input));
    if (!r.ok) throw new Error("create failed");
    return r;
  };

  it("numbers quotations in sequence: QT-<year>-0001, 0002, ...", async () => {
    expect((await create(0, quotation())).number).toBe(`QT-${year}-0001`);
    expect((await create(0, quotation())).number).toBe(`QT-${year}-0002`);
  });

  it("does not number proposals, and they do not use up quotation numbers", async () => {
    expect((await create(0, proposal)).number).toBeNull();
    expect((await create(0, quotation())).number).toBe(`QT-${year}-0003`);
  });

  it("never reuses a number after a delete", async () => {
    const r = await create(0, quotation());
    expect(r.number).toBe(`QT-${year}-0004`);
    await deleteDocument(db, ws[0], r.id);
    expect((await create(0, quotation())).number).toBe(`QT-${year}-0005`);
  });

  it("counts each workspace on its own", async () => {
    expect((await create(1, quotation())).number).toBe(`QT-${year}-0001`);
  });

  it("gives distinct numbers to saves made at the same moment", async () => {
    const results = await Promise.all(Array.from({ length: 6 }, () => create(1, quotation())));
    const numbers = results.map((r) => r.number);
    expect(new Set(numbers).size).toBe(6);
  });

  it("keeps a quotation's number when it is edited", async () => {
    const r = await create(0, quotation());
    await updateDocument(db, ws[0], r.id, ok(quotation({ title: "Changed" })));
    expect((await getDocument(db, ws[0], r.id, "quotation"))?.number).toBe(r.number);
  });

  it("numbers an older, unnumbered quotation the next time it is saved", async () => {
    const base = ok(quotation());
    const [old] = await db.insert(schema.documents).values({ workspaceId: ws[0], number: null, ...base }).returning();
    expect((await getDocument(db, ws[0], old.id, "quotation"))?.number).toBeNull();
    await updateDocument(db, ws[0], old.id, ok(quotation()));
    expect((await getDocument(db, ws[0], old.id, "quotation"))?.number).toMatch(new RegExp(`^QT-${year}-\\d{4}$`));
  });
});

describe("status tracking (real migrations, in-memory Postgres)", () => {
  let db: AppDb;
  const ws: string[] = [];
  const users: string[] = [];

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    for (let i = 0; i < 2; i++) {
      await db.insert(schema.user).values({ id: `s${i}`, name: "U", email: `s${i}@example.com`, emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: `s${i}` }).returning();
      ws.push(w.id);
      users.push(`s${i}`);
    }
  });

  const create = async (w: number, input: unknown) => {
    const r = await createDocument(db, ws[w], users[w], ok(input));
    if (!r.ok) throw new Error("create failed");
    return r;
  };

  it("starts as draft, changes by hand, and survives editing the content", async () => {
    const r = await create(0, quotation());
    expect((await getDocument(db, ws[0], r.id, "quotation"))?.status).toBe("draft");
    expect(await setDocumentStatus(db, ws[0], r.id, "sent")).toBe(true);
    await updateDocument(db, ws[0], r.id, ok(quotation({ title: "Edited after sending" })));
    const doc = await getDocument(db, ws[0], r.id, "quotation");
    expect(doc?.status).toBe("sent");
    expect(doc?.title).toBe("Edited after sending");
  });

  it("cannot change another workspace's document", async () => {
    const r = await create(0, quotation());
    expect(await setDocumentStatus(db, ws[1], r.id, "accepted")).toBe(false);
    expect((await getDocument(db, ws[0], r.id, "quotation"))?.status).toBe("draft");
  });

  it("filters the list by status", async () => {
    const r = await create(1, quotation());
    await create(1, quotation());
    await setDocumentStatus(db, ws[1], r.id, "accepted");
    const accepted = await listDocuments(db, ws[1], "quotation", 100, "accepted");
    expect(accepted.map((d) => d.id)).toEqual([r.id]);
    expect((await listDocuments(db, ws[1], "quotation")).length).toBe(2);
  });

  it("exposes the valid-until date for the Expired display", async () => {
    const r = await create(1, quotation({ issueDate: "2026-01-01", validUntil: "2026-01-31" }));
    const list = await listDocuments(db, ws[1], "quotation");
    expect(list.find((d) => d.id === r.id)?.validUntil).toBe("2026-01-31");
  });

  it("counts the pipeline honestly: INR value of sent and accepted quotations", async () => {
    const w = await db.insert(schema.workspaces).values({ name: "P", ownerUserId: users[0] }).returning();
    const id = w[0].id;
    const a = await createDocument(db, id, users[0], ok(quotation()));
    const b = await createDocument(db, id, users[0], ok(quotation()));
    const c = await createDocument(db, id, users[0], ok(quotation()));
    if (!a.ok || !b.ok || !c.ok) throw new Error("create failed");
    await setDocumentStatus(db, id, a.id, "sent");
    await setDocumentStatus(db, id, b.id, "accepted");
    await setDocumentStatus(db, id, c.id, "rejected");
    const stats = await getDashboardStats(db, id);
    expect([stats.sent, stats.accepted, stats.rejected]).toEqual([1, 1, 1]);
    expect(stats.sentInrMinor).toBe(14_750_000n);
    expect(stats.acceptedInrMinor).toBe(14_750_000n);
  });
});

describe("status display rules", () => {
  it("shows Expired only for draft or sent quotes past their valid-until date", () => {
    expect(displayStatus("sent", "2026-01-31", "2026-02-01")).toBe("expired");
    expect(displayStatus("draft", "2026-01-31", "2026-02-01")).toBe("expired");
    expect(displayStatus("sent", "2026-01-31", "2026-01-31")).toBe("sent"); // valid through the last day
    expect(displayStatus("accepted", "2026-01-31", "2026-02-01")).toBe("accepted");
    expect(displayStatus("rejected", "2026-01-31", "2026-02-01")).toBe("rejected");
    expect(displayStatus("sent", null, "2026-02-01")).toBe("sent");
  });

  it("win rate is accepted over answered, and empty until something is answered", () => {
    expect(winRatePercent(0, 0)).toBeNull();
    expect(winRatePercent(1, 2)).toBe(33);
    expect(winRatePercent(3, 0)).toBe(100);
  });
});
