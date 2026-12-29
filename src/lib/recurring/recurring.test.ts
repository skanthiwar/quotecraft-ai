import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import { schema, type AppDb } from "@/db";
import { addDays, addMonths } from "@/lib/dates";
import { prepareDocument } from "@/lib/documents/prepare";
import { createDocument, deleteDocument, listDocuments } from "@/lib/documents/repo";
import { createSchedule, deleteSchedule, getScheduleFor, listSchedules, runDueSchedules, setScheduleActive } from "./repo";
import { firstOnOrAfter, occurrence } from "./schedule";

describe("schedule dates", () => {
  it("adds months without drifting off the 31st", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2026-11-30", 3)).toBe("2027-02-28");
    expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
    // counted from the start, so March is back on the 31st
    expect(occurrence("2026-01-31", "monthly", 2)).toBe("2026-03-31");
  });
  it("weekly, quarterly and yearly", () => {
    expect(occurrence("2026-01-05", "weekly", 3)).toBe("2026-01-26");
    expect(occurrence("2026-01-05", "quarterly", 1)).toBe("2026-04-05");
    expect(occurrence("2024-02-29", "yearly", 1)).toBe("2025-02-28");
  });
  it("first date on or after: skips missed periods", () => {
    expect(firstOnOrAfter("2026-01-10", "monthly", "2026-01-10")).toBe("2026-01-10");
    expect(firstOnOrAfter("2026-01-10", "monthly", "2026-04-11")).toBe("2026-05-10");
  });
});

const TODAY = "2026-06-15";
const form = { currency: "INR", lines: [{ id: "a", description: "Retainer", quantity: "1", unitPrice: "50000" }], discountKind: "none", discountValue: "", taxKind: "gst_intra", gstRatePercent: "18" };

describe("repeating invoices (real migrations, in-memory Postgres)", () => {
  let db: AppDb;
  const ws: string[] = [];
  const users: string[] = [];

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    for (let i = 0; i < 2; i++) {
      await db.insert(schema.user).values({ id: `rc${i}`, name: "U", email: `rc${i}@example.com`, emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: `rc${i}` }).returning();
      ws.push(w.id);
      users.push(`rc${i}`);
    }
  });

  async function invoice(w = 0) {
    const p = prepareDocument({ type: "invoice", issueDate: "2026-05-01", dueDate: "2026-05-16", reference: "PO 7", clientName: "Sample Retail", title: "Retainer", notes: "Thanks", form });
    if (!p.ok) throw new Error("bad");
    const r = await createDocument(db, ws[w], users[w], p.doc);
    if (!r.ok) throw new Error("create");
    return r.id;
  }
  const invoices = async (w = 0) => (await listDocuments(db, ws[w], "invoice", 100, null)).filter((d) => d.status === "draft");

  it("creates a draft copy when due, with fresh dates, its own number, and advances the date", async () => {
    const src = await invoice();
    expect(await createSchedule(db, ws[0], { sourceDocumentId: src, frequency: "monthly", startDate: "2026-06-10", endDate: null, dueDays: 20 })).toMatchObject({ ok: true });
    const before = (await invoices()).length;
    const run = await runDueSchedules(db, TODAY);
    expect(run).toMatchObject({ due: 1, created: 1, failed: 0 });
    const after = await invoices();
    expect(after.length).toBe(before + 1);
    const made = (await db.select().from(schema.documents).where(eq(schema.documents.workspaceId, ws[0]))).find((d) => d.id !== src && d.type === "invoice")!;
    expect(made.status).toBe("draft");
    expect(made.number).toBeNull(); // a repeated draft is numbered when it is issued, like any other
    expect(made.totalMinor).toBe(5_900_000n);
    expect(made.content).toMatchObject({ issueDate: TODAY, dueDate: addDays(TODAY, 20), reference: "PO 7", title: "Retainer" });
    const s = (await getScheduleFor(db, ws[0], src))!;
    expect(s).toMatchObject({ nextRunDate: "2026-07-10", lastRunDate: TODAY, createdCount: 1, active: true, lastError: null });
  });

  it("running again the same day creates nothing", async () => {
    expect(await runDueSchedules(db, TODAY)).toMatchObject({ due: 0, created: 0 });
  });

  it("a long gap makes ONE draft, not one per missed period", async () => {
    const src = await invoice();
    await createSchedule(db, ws[0], { sourceDocumentId: src, frequency: "weekly", startDate: "2026-01-05", endDate: null, dueDays: 15 });
    const run = await runDueSchedules(db, TODAY);
    expect(run.created).toBe(1);
    expect((await getScheduleFor(db, ws[0], src))!.nextRunDate).toBe("2026-06-22");
  });

  it("stops after the end date", async () => {
    const src = await invoice();
    await createSchedule(db, ws[0], { sourceDocumentId: src, frequency: "monthly", startDate: "2026-06-15", endDate: "2026-06-30", dueDays: 15 });
    await runDueSchedules(db, TODAY);
    expect(await getScheduleFor(db, ws[0], src)).toMatchObject({ active: false, createdCount: 1 });
  });

  it("paused schedules do nothing; resuming skips ahead instead of firing at once", async () => {
    const src = await invoice();
    const r = await createSchedule(db, ws[0], { sourceDocumentId: src, frequency: "monthly", startDate: "2026-02-10", endDate: null, dueDays: 15 });
    if (!r.ok) throw new Error("x");
    expect(await setScheduleActive(db, ws[0], r.id, false, TODAY)).toBe(true);
    expect((await runDueSchedules(db, TODAY)).created).toBe(0);
    await setScheduleActive(db, ws[0], r.id, true, TODAY);
    const s = (await getScheduleFor(db, ws[0], src))!;
    expect(s).toMatchObject({ active: true, nextRunDate: "2026-07-10" });
    expect((await runDueSchedules(db, TODAY)).created).toBe(0);
  });

  it("keeps schedules per workspace: cannot repeat another workspace's invoice; one schedule per invoice", async () => {
    const other = await invoice(1);
    expect(await createSchedule(db, ws[0], { sourceDocumentId: other, frequency: "monthly", startDate: "2026-07-01", endDate: null, dueDays: 15 })).toMatchObject({ ok: false, reason: "not_found" });
    const mine = await invoice();
    await createSchedule(db, ws[0], { sourceDocumentId: mine, frequency: "monthly", startDate: "2026-07-01", endDate: null, dueDays: 15 });
    expect(await createSchedule(db, ws[0], { sourceDocumentId: mine, frequency: "weekly", startDate: "2026-07-01", endDate: null, dueDays: 15 })).toMatchObject({ ok: false, reason: "exists" });
    expect((await listSchedules(db, ws[1])).length).toBe(0);
    const s = (await getScheduleFor(db, ws[0], mine))!;
    expect(await deleteSchedule(db, ws[1], s.id)).toBe(false);
    expect(await deleteSchedule(db, ws[0], s.id)).toBe(true);
  });

  it("a deleted client does not skip a billing cycle; deleting the source removes the schedule", async () => {
    const [c] = await db.insert(schema.clients).values({ workspaceId: ws[1], name: "Gone Ltd" }).returning();
    const p = prepareDocument({ type: "invoice", issueDate: "2026-05-01", dueDate: null, clientId: c.id, clientName: "Gone Ltd", title: "T", notes: "", form });
    if (!p.ok) throw new Error("bad");
    const made = await createDocument(db, ws[1], users[1], p.doc);
    if (!made.ok) throw new Error("create");
    await createSchedule(db, ws[1], { sourceDocumentId: made.id, frequency: "monthly", startDate: "2026-06-01", endDate: null, dueDays: 10 });
    await db.delete(schema.clients).where(eq(schema.clients.id, c.id));
    const run = await runDueSchedules(db, TODAY);
    expect(run.created).toBeGreaterThanOrEqual(1);
    await deleteDocument(db, ws[1], made.id);
    expect(await getScheduleFor(db, ws[1], made.id)).toBeNull();
  });
});
