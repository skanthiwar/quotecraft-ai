import { bigint, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { documents } from "./documents";
import { workspaces } from "./workspace";

/**
 * A client's answer to a shared quotation: they accepted it or declined it, from the private link, by typing their
 * name. It is the record of what happened, kept apart from the document's `status` (which the owner can still change).
 *
 * `total_minor`, `currency` and `document_updated_at` are a snapshot of the quotation at the moment of the answer, so
 * the owner can see what was accepted and can be warned if the quotation was edited afterwards. `ip` and `user_agent`
 * are kept as evidence that the answer came from a real browser visit; they are shown only to the owner. A quotation
 * can be answered again only if the owner puts it back to Sent, so a document can have several rows over its life.
 * Workspace-scoped; deleted with the document or workspace.
 */
export const documentResponses = pgTable(
  "document_responses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    action: text("action", { enum: ["accepted", "declined"] }).notNull(),
    /** The name the client typed. Plain text, never trusted as an identity. */
    responderName: text("responder_name").notNull(),
    note: text("note").notNull().default(""),
    totalMinor: bigint("total_minor", { mode: "bigint" }),
    currency: text("currency"),
    documentUpdatedAt: timestamp("document_updated_at", { withTimezone: true }).notNull(),
    ip: text("ip"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("document_responses_doc_idx").on(t.workspaceId, t.documentId, t.createdAt)],
);
