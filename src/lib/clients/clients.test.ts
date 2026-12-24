import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import { schema, type AppDb } from "@/db";
import { gstinCheckChar } from "@/lib/business/gstin";
import { prepareDocument } from "@/lib/documents/prepare";
import { createDocument, getDashboardStats, getDocument, listDocumentsForClient, updateDocument } from "@/lib/documents/repo";
import {
  MAX_CLIENTS_PER_WORKSPACE,
  clientExists,
  createClient,
  deleteClient,
  getClient,
  listClientOptions,
  listClients,
  updateClient,
} from "./repo";
import { clientSchema } from "./validation";

const body14 = "27AAPFU0939F1Z";
const GSTIN = body14 + gstinCheckChar(body14);
const blank = { name: "", email: "", phone: "", gstin: "", address: "", city: "", state: "", pincode: "", notes: "" };
const client = (over: Partial<typeof blank> = {}) => clientSchema.parse({ ...blank, name: "Northwind Retail", ...over });

describe("client validation", () => {
  it("needs a name and turns blanks into null", () => {
    expect(clientSchema.safeParse(blank).success).toBe(false);
    expect(client()).toMatchObject({ name: "Northwind Retail", email: null, gstin: null, notes: null });
  });
  it("checks GSTIN, PIN, email and phone", () => {
    expect(client({ gstin: GSTIN.toLowerCase() }).gstin).toBe(GSTIN);
    expect(clientSchema.safeParse({ ...blank, name: "A", gstin: "27AAPFU0939F1ZX" }).success).toBe(false);
    expect(clientSchema.safeParse({ ...blank, name: "A", pincode: "12" }).success).toBe(false);
    expect(clientSchema.safeParse({ ...blank, name: "A", email: "nope" }).success).toBe(false);
    expect(clientSchema.safeParse({ ...blank, name: "A", phone: "call" }).success).toBe(false);
    expect(clientSchema.safeParse({ ...blank, name: "A".repeat(121) }).success).toBe(false);
  });
});

describe("client storage (real migrations, in-memory Postgres)", () => {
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

  const make = async (w: number, over: Partial<typeof blank> = {}) => {
    const r = await createClient(db, ws[w], client(over));
    if (!r.ok) throw new Error("limit");
    return r.id;
  };
  const quote = (clientId: string | null, clientName = "Northwind Retail") =>
    prepareDocument({
      type: "quotation", clientId, clientName, title: "T", notes: "",
      form: { currency: "INR", lines: [{ id: "a", description: "x", quantity: "1", unitPrice: "1000" }], discountKind: "none", discountValue: "", taxKind: "none", gstRatePercent: "18" },
    });
  const prepared = (r: ReturnType<typeof quote>) => { if (!r.ok) throw new Error("bad"); return r.doc; };

  it("creates, reads, updates and lists clients (sorted by name, case-insensitive)", async () => {
    const id = await make(0, { name: "zeta Corp", city: "Pune" });
    await make(0, { name: "Alpha Ltd" });
    expect(await getClient(db, ws[0], id)).toMatchObject({ name: "zeta Corp", city: "Pune" });
    expect(await updateClient(db, ws[0], id, client({ name: "Zeta Corp", gstin: GSTIN }))).toBe(true);
    expect((await getClient(db, ws[0], id))?.gstin).toBe(GSTIN);
    const names = (await listClients(db, ws[0])).map((c) => c.name);
    expect(names.indexOf("Alpha Ltd")).toBeLessThan(names.indexOf("Zeta Corp"));
    expect((await listClientOptions(db, ws[0])).length).toBe(names.length);
  });

  it("keeps workspaces isolated", async () => {
    const id = await make(0, { name: "Isolated Co" });
    expect(await getClient(db, ws[1], id)).toBeNull();
    expect(await updateClient(db, ws[1], id, client())).toBe(false);
    expect(await deleteClient(db, ws[1], id)).toBe(false);
    expect(await clientExists(db, ws[1], id)).toBe(false);
    expect((await listClients(db, ws[1])).length).toBe(0);
    expect(await clientExists(db, ws[0], id)).toBe(true);
  });

  it("links documents to a client and counts them", async () => {
    const id = await make(0, { name: "Linked Co" });
    const r = await createDocument(db, ws[0], users[0], prepared(quote(id, "Linked Co")));
    expect(r.ok).toBe(true);
    expect((await listClients(db, ws[0])).find((c) => c.id === id)?.documentCount).toBe(1);
    expect((await listDocumentsForClient(db, ws[0], id)).length).toBe(1);
    expect(await listDocumentsForClient(db, ws[1], id)).toEqual([]);
  });

  it("refuses a document that points at another workspace's client", async () => {
    const foreign = await make(1, { name: "Foreign Co" });
    expect(await createDocument(db, ws[0], users[0], prepared(quote(foreign)))).toEqual({ ok: false, reason: "client" });
    const ok = await createDocument(db, ws[0], users[0], prepared(quote(null)));
    if (!ok.ok) throw new Error("create failed");
    expect(await updateDocument(db, ws[0], ok.id, prepared(quote(foreign)))).toBe("client");
  });

  it("deleting a client keeps its documents and their saved client name", async () => {
    const id = await make(0, { name: "Doomed Co" });
    const r = await createDocument(db, ws[0], users[0], prepared(quote(id, "Doomed Co")));
    if (!r.ok) throw new Error("create failed");
    expect(await deleteClient(db, ws[0], id)).toBe(true);
    const doc = await getDocument(db, ws[0], r.id, "quotation");
    expect(doc).toMatchObject({ clientName: "Doomed Co", clientId: null });
  });

  it("counts clients on the dashboard", async () => {
    expect((await getDashboardStats(db, ws[0])).clients).toBe((await listClients(db, ws[0])).length);
  });

  it("stops at the per-workspace limit", async () => {
    const [full] = await db.insert(schema.workspaces).values({ name: "Full", ownerUserId: users[0] }).returning();
    await db.insert(schema.clients).values(Array.from({ length: MAX_CLIENTS_PER_WORKSPACE }, (_, i) => ({ workspaceId: full.id, name: `C${i}` })));
    expect(await createClient(db, full.id, client())).toEqual({ ok: false, reason: "limit" });
  });
});
