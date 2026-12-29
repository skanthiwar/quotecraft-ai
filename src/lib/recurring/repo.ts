import { and, asc, count, eq, lte, sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import type { RecurringFrequency } from "@/db/schema/recurring";
import { addDays, todayIst } from "@/lib/dates";
import { recordAudit } from "@/lib/audit";
import { invoiceContentSchema } from "@/lib/documents/schemas";
import { prepareDocument } from "@/lib/documents/prepare";
import { createDocument } from "@/lib/documents/repo";
import { planOf } from "@/lib/billing/repo";
import { logEvent } from "@/lib/log";
import { withoutRate } from "@/lib/quotation/compute-form";
import { firstOnOrAfter } from "./schedule";

const { recurringInvoices: r, documents: d, workspaces: w } = schema;

export const MAX_SCHEDULES_PER_WORKSPACE = 20;
/** One run of the daily job handles at most this many schedules; the rest are picked up the next day. */
const BATCH = 200;

export type ScheduleRow = typeof r.$inferSelect;

export interface NewSchedule {
  sourceDocumentId: string;
  frequency: RecurringFrequency;
  startDate: string;
  endDate: string | null;
  dueDays: number;
}

/** Schedules of one workspace, with the source invoice's number and title. Workspace-scoped. */
export async function listSchedules(db: AppDb, workspaceId: string) {
  return db
    .select({ schedule: r, number: d.number, title: d.title, clientName: d.clientName })
    .from(r)
    .innerJoin(d, eq(d.id, r.sourceDocumentId))
    .where(eq(r.workspaceId, workspaceId))
    .orderBy(asc(r.nextRunDate));
}

export async function getScheduleFor(db: AppDb, workspaceId: string, sourceDocumentId: string): Promise<ScheduleRow | null> {
  const [row] = await db.select().from(r).where(and(eq(r.workspaceId, workspaceId), eq(r.sourceDocumentId, sourceDocumentId))).limit(1);
  return row ?? null;
}

export async function createSchedule(
  db: AppDb,
  workspaceId: string,
  input: NewSchedule,
): Promise<{ ok: true; id: string } | { ok: false; reason: "not_found" | "exists" | "limit" }> {
  return db.transaction(async (tx) => {
    // Only an invoice of THIS workspace can be repeated.
    const [src] = await tx
      .select({ id: d.id })
      .from(d)
      .where(and(eq(d.id, input.sourceDocumentId), eq(d.workspaceId, workspaceId), eq(d.type, "invoice")))
      .limit(1);
    if (!src) return { ok: false as const, reason: "not_found" as const };
    const [{ n }] = await tx.select({ n: count() }).from(r).where(eq(r.workspaceId, workspaceId));
    const plan = await planOf(tx as unknown as AppDb, workspaceId);
    if (n >= Math.min(MAX_SCHEDULES_PER_WORKSPACE, plan.limits.recurringSchedules)) return { ok: false as const, reason: "limit" as const };
    const [row] = await tx
      .insert(r)
      .values({ workspaceId, ...input, nextRunDate: input.startDate })
      .onConflictDoNothing()
      .returning({ id: r.id });
    if (!row) return { ok: false as const, reason: "exists" as const };
    return { ok: true as const, id: row.id };
  });
}

/** Pause or resume. Resuming moves the next run to the first date on the schedule that is still ahead, so a long pause does not fire at once. */
export async function setScheduleActive(db: AppDb, workspaceId: string, id: string, active: boolean, today = todayIst()): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(r).where(and(eq(r.id, id), eq(r.workspaceId, workspaceId))).for("update").limit(1);
    if (!row) return false;
    const next = active ? firstOnOrAfter(row.startDate, row.frequency, addDays(today, 1)) : row.nextRunDate;
    const finished = active && row.endDate !== null && next > row.endDate;
    await tx.update(r).set({ active: active && !finished, nextRunDate: next, lastError: null }).where(eq(r.id, id));
    return true;
  });
}

export async function deleteSchedule(db: AppDb, workspaceId: string, id: string): Promise<boolean> {
  const rows = await db.delete(r).where(and(eq(r.id, id), eq(r.workspaceId, workspaceId))).returning({ id: r.id });
  return rows.length > 0;
}

export interface RunSummary {
  due: number;
  created: number;
  failed: number;
}

/**
 * Creates the drafts that are due. Safe to run twice (or at once): each schedule is locked in its own
 * transaction (`FOR UPDATE SKIP LOCKED`), and the draft and the schedule's next date are saved together,
 * so there is never a draft without an advanced date, or a date advanced without its draft.
 * Missed periods produce one draft, dated today, not one per missed period.
 */
export async function runDueSchedules(db: AppDb, today = todayIst()): Promise<RunSummary> {
  const due = await db
    .select({ id: r.id })
    .from(r)
    .where(and(eq(r.active, true), lte(r.nextRunDate, today)))
    .orderBy(asc(r.nextRunDate))
    .limit(BATCH);
  const summary: RunSummary = { due: due.length, created: 0, failed: 0 };

  for (const { id } of due) {
    try {
      const outcome = await db.transaction(async (tx) => {
        const [row] = await tx.select().from(r).where(and(eq(r.id, id), eq(r.active, true), lte(r.nextRunDate, today))).for("update", { skipLocked: true }).limit(1);
        if (!row) return null; // someone else got it, or it was paused meanwhile

        const fail = async (message: string, deactivate: boolean) => {
          await tx.update(r).set({ lastError: message, ...(deactivate ? { active: false } : {}) }).where(eq(r.id, id));
          return { ok: false as const, row, message };
        };

        const [src] = await tx
          .select({ content: d.content })
          .from(d)
          .where(and(eq(d.id, row.sourceDocumentId), eq(d.workspaceId, row.workspaceId), eq(d.type, "invoice")))
          .limit(1);
        const content = src ? invoiceContentSchema.safeParse(src.content) : null;
        if (!content?.success) return fail("The invoice this repeats could not be read, so no draft was made. Check it, then resume.", true);

        const [owner] = await tx.select({ userId: w.ownerUserId }).from(w).where(eq(w.id, row.workspaceId)).limit(1);
        const { clientId } = (await tx.select({ clientId: d.clientId }).from(d).where(eq(d.id, row.sourceDocumentId)).limit(1))[0] ?? { clientId: null };
        const prepared = prepareDocument({
          type: "invoice",
          issueDate: today,
          dueDate: addDays(today, row.dueDays),
          reference: content.data.reference,
          clientId,
          clientName: content.data.clientName,
          title: content.data.title,
          notes: content.data.notes,
          form: withoutRate(content.data.form),
        });
        if (!prepared.ok) return fail("The invoice this repeats has amounts that are not valid, so no draft was made. Fix it, then resume.", true);

        // Keep the client link only if that client still exists in this workspace (createDocument checks).
        const created = await createDocument(tx as unknown as AppDb, row.workspaceId, owner?.userId ?? "", prepared.doc);
        if (!created.ok) {
          if (created.reason === "plan") return fail("This month's new-document allowance on your plan is used up, so no draft was made. It will try again tomorrow, or upgrade your plan.", false);
          if (created.reason === "series_full") return fail("The invoice numbers for this financial year have run out (9,999 is the most GST allows), so no draft was made.", false);
          if (created.reason === "limit") return fail("Your account is full, so no draft was made. Delete some documents; it will try again tomorrow.", false);
          // The client was deleted: make the draft without the link rather than skip a billing cycle.
          const retry = await createDocument(tx as unknown as AppDb, row.workspaceId, owner?.userId ?? "", { ...prepared.doc, clientId: null });
          if (!retry.ok) return fail("A draft could not be created this time. It will try again tomorrow.", false);
          return finish(retry.id, retry.number);
        }
        return finish(created.id, created.number);

        async function finish(docId: string, number: string | null) {
          const next = firstOnOrAfter(row.startDate, row.frequency, addDays(today, 1));
          const ended = row.endDate !== null && next > row.endDate;
          await tx
            .update(r)
            .set({ nextRunDate: next, lastRunDate: today, createdCount: sql`${r.createdCount} + 1`, lastError: null, active: !ended })
            .where(eq(r.id, id));
          return { ok: true as const, row, docId, number };
        }
      });

      if (!outcome) continue;
      if (outcome.ok) {
        summary.created++;
        await recordAudit(db, {
          workspaceId: outcome.row.workspaceId,
          userId: null,
          action: "recurring.run",
          targetId: outcome.docId,
          summary: `A repeating invoice made draft ${outcome.number ?? "invoice"}`,
        });
      } else {
        summary.failed++;
        await recordAudit(db, { workspaceId: outcome.row.workspaceId, userId: null, action: "recurring.run", targetId: outcome.row.sourceDocumentId, summary: outcome.message });
      }
    } catch (e) {
      summary.failed++;
      logEvent("error", "recurring.run_failed", { scheduleId: id, message: e instanceof Error ? e.message : String(e) });
    }
  }
  return summary;
}
