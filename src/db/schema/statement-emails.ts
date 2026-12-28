import { index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { statementShares } from "./statement-shares";
import { workspaces } from "./workspace";

/**
 * A record of each client statement the owner emailed. Like `document_emails`, it exists so the page can say
 * "Emailed to x on <date>", so the daily send cap covers statements too, and so the owner can see what went out.
 * `status` is "sent" when the email service ACCEPTED the message, which is not proof of delivery or that anyone
 * read it. A statement has no document row, so each email points at the statement's share link. Workspace-scoped;
 * deleted with the link, the client or the workspace.
 */
export const statementEmails = pgTable(
  "statement_emails",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    shareId: uuid("share_id")
      .notNull()
      .references(() => statementShares.id, { onDelete: "cascade" }),
    toEmail: text("to_email").notNull(),
    status: text("status", { enum: ["sent", "failed"] }).notNull(),
    /** Plain-words reason when it failed (never a key or a raw provider body). */
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("statement_emails_share_idx").on(t.workspaceId, t.shareId, t.createdAt), index("statement_emails_day_idx").on(t.workspaceId, t.createdAt)],
);
