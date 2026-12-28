import { boolean, date, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { documents } from "./documents";
import { workspaces } from "./workspace";

/**
 * Automatic payment reminders for ONE invoice, switched on by the owner (never on by default). A daily job emails
 * the client when `next_run_date` arrives, until the invoice is paid, cancelled or the owner turns it off, or the
 * limit is reached. Every send still passes the same server checks as a manual reminder. `to_email`, `reply_to`
 * and `base_url` are what the owner confirmed when switching it on: the job has no browser, so the site address
 * for the invoice link is the one the owner was using then. Workspace-scoped; deleted with the invoice or workspace.
 */
export const reminderSchedules = pgTable(
  "reminder_schedules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    toEmail: text("to_email").notNull(),
    replyTo: text("reply_to").notNull(),
    baseUrl: text("base_url").notNull(),
    active: boolean("active").notNull().default(true),
    nextRunDate: date("next_run_date", { mode: "string" }).notNull(),
    /** The plan this schedule follows: days between reminders and how many in all (defaults: weekly, 3). */
    everyDays: integer("every_days").notNull().default(7),
    maxCount: integer("max_count").notNull().default(3),
    /** True when a client's rule created this schedule; the owner taking over by hand sets it back to false. */
    fromClientRule: boolean("from_client_rule").notNull().default(false),
    /** Reminders this schedule has sent (accepted by the email service). */
    sentCount: integer("sent_count").notNull().default(0),
    /** Sends in a row that the email service refused. Three in a row switch it off. */
    failCount: integer("fail_count").notNull().default(0),
    lastSentAt: timestamp("last_sent_at", { withTimezone: true }),
    /** Plain-words reason it stopped or last failed; cleared by the next good send. */
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("reminder_schedules_doc_uniq").on(t.documentId), index("reminder_schedules_due_idx").on(t.active, t.nextRunDate), index("reminder_schedules_workspace_idx").on(t.workspaceId)],
);
