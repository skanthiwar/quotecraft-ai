import { date, index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { documents } from "./documents";
import { workspaces } from "./workspace";

/**
 * "Send this invoice on <date>": ONE scheduled send per invoice, set by the owner (never on by default). A daily job emails
 * the client the invoice link and PDF when `send_date` arrives, marking a draft as Sent first. Everything is checked again at
 * send time, and what the client gets is the invoice as saved THEN. `to_email`, `reply_to`, `message` and `base_url` are what
 * the owner confirmed when scheduling: the job has no browser, so the site address for the link is the one the owner was using.
 * Status: "scheduled" (waiting), "sending" (claimed by a run), "sent", "cancelled" (by the owner, or because the invoice
 * changed so that sending no longer makes sense) or "failed" (the email did not go; `note` says why in plain words).
 * Workspace-scoped; deleted with the invoice or workspace.
 */
export const sendSchedules = pgTable(
  "send_schedules",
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
    message: text("message").notNull().default(""),
    sendDate: date("send_date", { mode: "string" }).notNull(),
    status: text("status", { enum: ["scheduled", "sending", "sent", "cancelled", "failed"] }).notNull().default("scheduled"),
    /** Plain-words reason it was cancelled, failed or was moved a day; never a key or a raw provider body. */
    note: text("note"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("send_schedules_doc_uniq").on(t.documentId), index("send_schedules_due_idx").on(t.status, t.sendDate), index("send_schedules_workspace_idx").on(t.workspaceId)],
);
