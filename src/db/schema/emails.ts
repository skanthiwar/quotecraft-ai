import { index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { documents } from "./documents";
import { workspaces } from "./workspace";

/**
 * A record of each document the owner emailed to a client. It exists so the page can say "Emailed to x on <date>",
 * so a daily send cap can be enforced, and so the owner can see what went out. `status` is "sent" when the email
 * service ACCEPTED the message. That is not proof of delivery or that anyone read it (we cannot see either), and the
 * page says so. Workspace-scoped like everything else; deleting the document or workspace deletes its rows.
 */
export const documentEmails = pgTable(
  "document_emails",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    /** "document": the document itself was sent. "reminder": a payment reminder for an unpaid invoice. */
    kind: text("kind", { enum: ["document", "reminder"] }).notNull().default("document"),
    toEmail: text("to_email").notNull(),
    status: text("status", { enum: ["sent", "failed"] }).notNull(),
    /** Plain-words reason when it failed (never a key or a raw provider body). */
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("document_emails_doc_idx").on(t.workspaceId, t.documentId, t.createdAt), index("document_emails_day_idx").on(t.workspaceId, t.createdAt)],
);
