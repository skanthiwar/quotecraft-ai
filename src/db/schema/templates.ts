import { index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { templateTypes } from "./documents";
import { workspaces } from "./workspace";

/**
 * A user's reusable starting point for a quotation or proposal. Workspace-scoped like everything else
 * (every query filters by workspace_id). `content` is a document's content WITHOUT the client or dates:
 * quotation = {title, notes, form}, proposal = {title, sections}. Validated with the document schemas.
 */
export const templates = pgTable(
  "templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    type: text("type", { enum: templateTypes }).notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    content: jsonb("content").notNull(),
    createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("templates_workspace_type_idx").on(t.workspaceId, t.type, t.createdAt)],
);
