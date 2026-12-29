import { index, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";

/**
 * Multi-tenancy: every piece of customer data (clients, documents, business
 * profile...) will belong to a WORKSPACE, never directly to a user. Today each
 * user gets one personal workspace at sign-up. When team features arrive, more
 * users can join a workspace without any data migration.
 *
 * RULE: every query on customer data must filter by the current workspace id.
 */
export const workspaces = pgTable("workspaces", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  // How document numbers look: "calendar" = INV-2026-0007, "financial" = INV-2026-27-0007 (April to March). Existing accounts stay on calendar;
  // new accounts are created with "financial" (see the sign-up hook in lib/auth/auth.ts).
  numberStyle: text("number_style", { enum: ["calendar", "financial"] }).notNull().default("calendar"),
  // restrict: deleting a user must be a deliberate process (data retention), not a silent cascade.
  ownerUserId: text("owner_user_id")
    .notNull()
    .references(() => user.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const workspaceRoles = ["owner", "admin", "member"] as const;
export type WorkspaceRole = (typeof workspaceRoles)[number];

export const workspaceMembers = pgTable(
  "workspace_members",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role", { enum: workspaceRoles }).notNull().default("owner"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.userId] }), index("workspace_members_user_idx").on(t.userId)],
);
