import { bigint, index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { clients } from "./clients";
import { workspaces } from "./workspace";

export const documentTypes = ["quotation", "proposal"] as const;
export type DocumentType = (typeof documentTypes)[number];

/**
 * Saved quotations and proposals. Every row belongs to a WORKSPACE, and every
 * query must filter by it (see lib/documents/repo.ts).
 *
 * `content` holds what the user typed (all strings). `total_minor` is computed
 * by the SERVER with the money engine when saving, never taken from the browser,
 * so lists and the dashboard can show totals without recalculating.
 * There is deliberately no "sent/viewed/accepted" status yet: nothing tracks those.
 */
export const documents = pgTable(
  "documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    type: text("type", { enum: documentTypes }).notNull(),
    title: text("title").notNull().default(""),
    // The name as it was when the document was written (never changes if the client is renamed later).
    clientName: text("client_name").notNull().default(""),
    // Optional link to a saved client. Deleting the client keeps the document.
    clientId: uuid("client_id").references(() => clients.id, { onDelete: "set null" }),
    currency: text("currency"), // quotations only
    totalMinor: bigint("total_minor", { mode: "bigint" }), // quotations only, in paise/cents
    content: jsonb("content").notNull(),
    createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("documents_workspace_type_updated_idx").on(t.workspaceId, t.type, t.updatedAt),
    index("documents_client_idx").on(t.clientId),
  ],
);
