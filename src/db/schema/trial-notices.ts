import { date, pgTable, timestamp, uuid } from "drizzle-orm/pg-core";
import { workspaces } from "./workspace";

/**
 * "Your free trial ends soon": the one email each owner gets before the trial runs out. One row per workspace, ever: the row
 * is claimed (inserted) BEFORE sending so overlapping daily runs cannot send it twice, and removed again if the send fails so
 * the next day can retry while the trial lasts. Goes only to the owner's own verified sign-in address. Deleted with the workspace.
 */
export const trialNotices = pgTable("trial_notices", {
  workspaceId: uuid("workspace_id")
    .primaryKey()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  /** The India date the notice was sent for. */
  sentOn: date("sent_on", { mode: "string" }).notNull(),
  /** The trial end date the owner was told, so a later change to the trial length cannot make the record misleading. */
  trialEndsOn: date("trial_ends_on", { mode: "string" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});
