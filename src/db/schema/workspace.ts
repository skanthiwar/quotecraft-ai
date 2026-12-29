import { sql } from "drizzle-orm";
import { index, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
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

// "accountant" is read-only. The column is plain text (no database constraint), so adding a role needs no migration.
export const workspaceRoles = ["owner", "admin", "member", "accountant"] as const;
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

export const inviteRoles = ["admin", "member", "accountant"] as const;
export type InviteRole = (typeof inviteRoles)[number];

/**
 * An invitation to join a workspace. The link's secret is never stored: only its SHA-256 hash, so a database
 * leak cannot be turned into working links. Single use (`accepted_at`), expiring (`expires_at`), and the owner
 * or an admin can cancel it (`cancelled_at`). Deleting the workspace deletes its invitations.
 */
export const workspaceInvites = pgTable(
  "workspace_invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role", { enum: inviteRoles }).notNull(),
    tokenHash: text("token_hash").notNull(),
    invitedByUserId: text("invited_by_user_id").references(() => user.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("workspace_invites_token_uniq").on(t.tokenHash), index("workspace_invites_workspace_idx").on(t.workspaceId)],
);

export const ownershipStatuses = ["pending", "accepted", "declined", "cancelled"] as const;
export type OwnershipStatus = (typeof ownershipStatuses)[number];

/**
 * An offer to hand a workspace to another member. Nothing changes until that member accepts. At most ONE offer is open (pending) per
 * workspace (a partial unique index). An offer that has passed `expires_at`, or whose person is no longer a member, is simply not valid
 * (it is closed the next time someone makes an offer). Deleting the workspace or either person deletes the row.
 */
export const ownershipTransfers = pgTable(
  "ownership_transfers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    fromUserId: text("from_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    toUserId: text("to_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    status: text("status", { enum: ownershipStatuses }).notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("ownership_transfers_one_open_idx").on(t.workspaceId).where(sql`status = 'pending'`),
    index("ownership_transfers_to_user_idx").on(t.toUserId),
  ],
);
