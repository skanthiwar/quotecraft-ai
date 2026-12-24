import { boolean, date, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { documents } from "./documents";
import { workspaces } from "./workspace";

export const recurringFrequencies = ["weekly", "monthly", "quarterly", "yearly"] as const;
export type RecurringFrequency = (typeof recurringFrequencies)[number];

/**
 * A repeat schedule for one saved invoice. On each due date a daily job creates a DRAFT copy of that invoice
 * (its lines as they are saved at that moment). Nothing is sent: the owner reviews and issues each draft.
 * Workspace-scoped; deleting the source invoice deletes its schedule. `start_date` is the anchor, so a
 * schedule that began on the 31st keeps landing on the last day of shorter months.
 */
export const recurringInvoices = pgTable(
  "recurring_invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    sourceDocumentId: uuid("source_document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    frequency: text("frequency", { enum: recurringFrequencies }).notNull(),
    startDate: date("start_date", { mode: "string" }).notNull(),
    nextRunDate: date("next_run_date", { mode: "string" }).notNull(),
    endDate: date("end_date", { mode: "string" }),
    /** Days from the draft's invoice date to its due date. */
    dueDays: integer("due_days").notNull().default(15),
    active: boolean("active").notNull().default(true),
    lastRunDate: date("last_run_date", { mode: "string" }),
    createdCount: integer("created_count").notNull().default(0),
    /** Plain-words reason the last run did not create a draft; cleared by the next good run. */
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("recurring_source_uniq").on(t.sourceDocumentId),
    index("recurring_due_idx").on(t.active, t.nextRunDate),
    index("recurring_workspace_idx").on(t.workspaceId),
  ],
);
