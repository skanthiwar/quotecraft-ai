import { index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { workspaces } from "./workspace";

/**
 * A record of important things that happened in a workspace: sign-ins, password changes, and creating,
 * editing or deleting documents, clients and templates. It is the owner's own activity trail and is
 * shown under Settings. Rows are only ever added, never edited. `ip` is stored for security events
 * (sign-ins) only. Never put passwords, tokens or document contents in `summary`.
 */
export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    action: text("action").notNull(), // e.g. "document.create"; see lib/audit.ts
    targetId: text("target_id"),
    summary: text("summary").notNull(),
    ip: text("ip"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("audit_log_workspace_created_idx").on(t.workspaceId, t.createdAt)],
);
