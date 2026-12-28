import { boolean, date, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { workspaces } from "./workspace";

/**
 * The owner's morning summary email: one row per workspace, OFF until the owner switches it on in Settings. It goes only to the
 * owner's own sign-in address, never to a client. `last_sent_on` (an India date) is claimed before sending so two overlapping
 * runs cannot send it twice in one day. `base_url` is the site address the owner was using when switching it on (the daily job
 * has no browser), used only for the link back to the app. Workspace-scoped; deleted with the workspace or user.
 */
export const ownerDigests = pgTable("owner_digests", {
  workspaceId: uuid("workspace_id")
    .primaryKey()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  enabled: boolean("enabled").notNull().default(false),
  baseUrl: text("base_url").notNull(),
  lastSentOn: date("last_sent_on", { mode: "string" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
