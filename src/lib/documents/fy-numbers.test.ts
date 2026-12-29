import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import { counterYear, formatNumber, getNumberStyle, MAX_TAX_SERIES, nextNumber, peekNextNumber, setNumberStyle, yearLabel } from "./numbers";
import { prepareDocument } from "./prepare";
import { changeDocumentStatus, createDocument, updateDocument } from "./repo";

let db: AppDb;
let sessionWorkspace = "";
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("@/lib/auth/session", () => ({
  getSessionFromRequest: async () => (sessionWorkspace ? { user: { id: "fy0", name: "U", email: "fy0@example.com" }, workspaceId: sessionWorkspace, role: "owner" } : null),
  unauthorized: () => Response.json({ error: "Your session has ended." }, { status: 401 }),
}));

import { PUT as numberingRoute } from "@/app/api/settings/numbering/route";

const ws: Record<string, string> = {};
const mk = async (key: string, style?: "calendar" | "financial") => {
  await db.insert(schema.user).values({ id: key, name: "U", email: `${key}@example.com`, emailVerified: true }).onConflictDoNothing();
  const [w] = await db.insert(schema.workspaces).values({ name: key, ownerUserId: key, ...(style ? { numberStyle: style } : {}) }).returning({ id: schema.workspaces.id });
  ws[key] = w.id;
  return w.id;
};
const at = (iso: string) => vi.useFakeTimers({ toFake: ["Date"] }).setSystemTime(new Date(`${iso}T06:00:00Z`));
const num = (w: string, type: "invoice" | "quotation" | "credit_note" | "receipt" = "invoice") => db.transaction((tx) => nextNumber(tx, w, type));

const form = { currency: "INR", lines: [{ id: "a", description: "Design", quantity: "1", unitPrice: "1000" }], discountKind: "none", discountValue: "", taxKind: "none", gstRatePercent: "0" };
const invoice = () => prepareDocument({ type: "invoice", issueDate: "2026-12-01", dueDate: "2026-12-20", clientName: "Sample Retail", title: "Site", notes: "", form });

beforeAll(async () => {
  // (user "fy0" is created below, after the database exists)
  const pg = drizzle(new PGlite(), { schema });
  await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  db = pg as unknown as AppDb;
  await db.insert(schema.user).values({ id: "fy0", name: "U", email: "fy0@example.com", emailVerified: true });
});
afterEach(() => vi.useRealTimers());

describe("financial-year document numbers (real migrations, in-memory Postgres)", () => {
  it("pure helpers: financial year starts in April, counter years never equal a calendar year", () => {
    expect(yearLabel("financial", "2026-04-01")).toBe("2026-27");
    expect(yearLabel("financial", "2027-03-31")).toBe("2026-27");
    expect(yearLabel("financial", "2027-01-15")).toBe("2026-27");
    expect(yearLabel("financial", "2026-03-31")).toBe("2025-26");
    expect(yearLabel("financial", "2099-04-01")).toBe("2099-00");
    expect(yearLabel("calendar", "2026-12-29")).toBe("2026");
    expect(counterYear("calendar", "2026-12-29")).toBe(2026);
    expect(counterYear("financial", "2026-12-29")).toBe(202627);
    expect(formatNumber("invoice", "financial", "2026-12-29", 7)).toBe("INV-2026-27-0007");
    expect(formatNumber("quotation", "calendar", "2026-12-29", 7)).toBe("QT-2026-0007");
    expect(formatNumber("receipt", "financial", "2026-05-01", 12)).toBe("RCT-2026-27-0012");
    expect(formatNumber("credit_note", "financial", "2026-05-01", 1)).toBe("CN-2026-27-0001");
    expect(formatNumber("invoice", "financial", "2026-05-01", 9999)!.length).toBe(16);
  });

  it("an account with no choice made stays on calendar numbers; a financial one gets financial numbers", async () => {
    const a = await mk("fy1");
    const b = await mk("fy2", "financial");
    expect(await getNumberStyle(db, a)).toBe("calendar");
    at("2026-12-29");
    expect(await num(a)).toBe("INV-2026-0001");
    expect(await num(a)).toBe("INV-2026-0002");
    expect(await num(b)).toBe("INV-2026-27-0001");
    expect(await num(b, "quotation")).toBe("QT-2026-27-0001");
    expect(await num(b, "credit_note")).toBe("CN-2026-27-0001");
    expect(await num(b, "receipt")).toBe("RCT-2026-27-0001");
  });

  it("restarts at 0001 on 1 April (India time) and keeps going until then", async () => {
    const w = await mk("fy3", "financial");
    at("2027-03-31");
    expect(await num(w)).toBe("INV-2026-27-0001");
    expect(await num(w)).toBe("INV-2026-27-0002");
    // 31 March 20:00 UTC is already 1 April 01:30 in India.
    vi.useFakeTimers({ toFake: ["Date"] }).setSystemTime(new Date("2027-03-31T20:00:00Z"));
    expect(await num(w)).toBe("INV-2027-28-0001");
    at("2027-04-01");
    expect(await num(w)).toBe("INV-2027-28-0002");
  });

  it("switching keeps each series, changes only new numbers, and never clashes", async () => {
    const w = await mk("fy4");
    at("2026-12-29");
    expect(await num(w)).toBe("INV-2026-0001");
    await setNumberStyle(db, w, "financial");
    expect(await num(w)).toBe("INV-2026-27-0001");
    expect(await peekNextNumber(db, w, "financial")).toBe("INV-2026-27-0002");
    expect(await peekNextNumber(db, w, "calendar")).toBe("INV-2026-0002");
    await setNumberStyle(db, w, "calendar");
    expect(await num(w)).toBe("INV-2026-0002");
    // peeking used nothing up
    expect(await peekNextNumber(db, w, "financial")).toBe("INV-2026-27-0002");
  });

  it("two numbers at the same moment are never the same", async () => {
    const w = await mk("fy5", "financial");
    at("2026-12-29");
    const got = await Promise.all(Array.from({ length: 8 }, () => num(w)));
    expect(new Set(got).size).toBe(8);
  });

  it("each workspace has its own series", async () => {
    const x = await mk("fy6", "financial");
    const y = await mk("fy7", "financial");
    at("2026-12-29");
    expect(await num(x)).toBe("INV-2026-27-0001");
    expect(await num(y)).toBe("INV-2026-27-0001");
  });

  it("stops at 9,999 invoices in a financial year: the last one cannot be issued, nothing is used up, and other things are still numbered", async () => {
    const w = await mk("fy8", "financial");
    at("2026-12-29");
    await db.insert(schema.documentCounters).values({ workspaceId: w, type: "invoice", year: 202627, last: MAX_TAX_SERIES - 1 });
    const prep = invoice();
    if (!prep.ok) throw new Error("bad fixture");
    const a = await createDocument(db, w, "fy0", prep.doc);
    const b = await createDocument(db, w, "fy0", prep.doc);
    if (!a.ok || !b.ok) throw new Error("drafts are always saved: they use no number");
    expect(a.number).toBeNull();
    const numberOf = async (id: string) => (await db.select().from(schema.documents).where(eq(schema.documents.id, id)))[0];
    expect(await changeDocumentStatus(db, w, a.id, "sent")).toBe("ok");
    expect((await numberOf(a.id)).number).toBe("INV-2026-27-9999");
    expect(await changeDocumentStatus(db, w, b.id, "sent")).toBe("series_full");
    expect((await numberOf(b.id)).status).toBe("draft"); // the failed issue changed nothing
    expect((await numberOf(b.id)).number).toBeNull();
    const [c] = await db.select().from(schema.documentCounters).where(eq(schema.documentCounters.workspaceId, w));
    expect(c.last).toBe(MAX_TAX_SERIES); // and used nothing up
    expect(await num(w, "quotation")).toBe("QT-2026-27-0001");
    expect(await num(w, "receipt")).toBe("RCT-2026-27-0001");
  });

  it("an issued invoice without a number (very old data) gets one in the current style when saved; a draft stays unnumbered", async () => {
    const w = await mk("fy9", "financial");
    at("2026-12-29");
    const prep = invoice();
    if (!prep.ok) throw new Error("bad fixture");
    const made = await createDocument(db, w, "fy0", prep.doc);
    if (!made.ok) throw new Error("create failed");
    expect(await updateDocument(db, w, made.id, prep.doc)).toBe("ok");
    expect((await db.select().from(schema.documents).where(eq(schema.documents.id, made.id)))[0].number).toBeNull(); // saving a draft never numbers it
    await db.update(schema.documents).set({ status: "sent", number: null }).where(eq(schema.documents.id, made.id));
    expect(await updateDocument(db, w, made.id, prep.doc)).toBe("ok");
    const [row] = await db.select().from(schema.documents).where(eq(schema.documents.id, made.id));
    expect(row.number).toBe("INV-2026-27-0001");
  });

  it("the settings route changes the style, rejects nonsense, and needs a session", async () => {
    const w = await mk("fy10");
    const call = (body: unknown) => numberingRoute(new Request("https://app.example.com/api/settings/numbering", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    sessionWorkspace = "";
    expect((await call({ style: "financial" })).status).toBe(401);
    sessionWorkspace = w;
    expect((await call({ style: "weekly" })).status).toBe(422);
    expect(await getNumberStyle(db, w)).toBe("calendar");
    expect((await call({ style: "financial" })).status).toBe(200);
    expect(await getNumberStyle(db, w)).toBe("financial");
    const audits = await db.select().from(schema.auditLog).where(eq(schema.auditLog.workspaceId, w));
    expect(audits.some((a) => a.action === "numbering.style")).toBe(true);
    sessionWorkspace = "";
  });
});
