import { boolean, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { documents } from "./documents";
import { workspaces } from "./workspace";

/**
 * A private link to one document, for the owner to send to a client (WhatsApp, SMS, any email).
 * Anyone who has the link can read that ONE document and download its PDF: nothing else in the account.
 *
 * `token` is 32 random bytes (43 characters of base64url): not guessable, so it is the only key to the page.
 * One row per document; "make a new link" replaces the token (the old link stops working at once) and
 * resets the counts. "Turn off" keeps the row but sets `active` false.
 *
 * The view counts are real: they are bumped by a request the opened page itself makes in a browser, never
 * by a link-preview robot, and never by the owner's own signed-in visit. `view_count` counts visits at
 * least 30 minutes apart, not page refreshes. Deleting the document deletes its link.
 */
export const shareLinks = pgTable(
  "share_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    token: text("token").notNull(),
    active: boolean("active").notNull().default(true),
    viewCount: integer("view_count").notNull().default(0),
    firstViewedAt: timestamp("first_viewed_at", { withTimezone: true }),
    lastViewedAt: timestamp("last_viewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("share_links_token_uniq").on(t.token),
    uniqueIndex("share_links_document_uniq").on(t.documentId),
    index("share_links_workspace_idx").on(t.workspaceId),
  ],
);
