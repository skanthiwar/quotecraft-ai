import { boolean, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { clients } from "./clients";
import { workspaces } from "./workspace";

/**
 * "Automatic payment reminders for ALL of this client's invoices": one rule per client, switched on by the owner (never on by
 * default). The daily job gives each of the client's Sent invoices that has a due date and a balance its own reminder schedule
 * (`reminder_schedules`, flagged `from_client_rule`), unless that invoice already has one, so an invoice the owner turned off by
 * hand stays off. `to_email`, `reply_to` and `base_url` are what the owner confirmed when switching it on (the job has no
 * browser). Turning the rule off also stops the schedules it created. Workspace-scoped; deleted with the client or workspace.
 */
export const clientReminderRules = pgTable("client_reminder_rules", {
  clientId: uuid("client_id")
    .primaryKey()
    .references(() => clients.id, { onDelete: "cascade" }),
  workspaceId: uuid("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  toEmail: text("to_email").notNull(),
  replyTo: text("reply_to").notNull(),
  baseUrl: text("base_url").notNull(),
  firstAfterDays: integer("first_after_days").notNull().default(1),
  everyDays: integer("every_days").notNull().default(7),
  maxCount: integer("max_count").notNull().default(3),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
