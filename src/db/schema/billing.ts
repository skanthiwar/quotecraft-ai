import { boolean, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { workspaces } from "./workspace";

/**
 * A workspace's paid subscription, as last reported by Razorpay. We never decide "paid" ourselves: this row
 * is only written from a signed Razorpay webhook, or from a status fetched from Razorpay's API by the server.
 * `status` is Razorpay's own word (created, authenticated, active, pending, halted, cancelled, completed,
 * expired, paused). The plan a workspace gets is derived from it in lib/billing/entitlement.ts.
 */
export const subscriptions = pgTable(
  "subscriptions",
  {
    workspaceId: uuid("workspace_id")
      .primaryKey()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    razorpaySubscriptionId: text("razorpay_subscription_id").notNull().unique(),
    status: text("status").notNull(),
    /** End of the period already paid for. A cancelled subscription keeps Pro until then. */
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    /** When the newest webhook we applied was sent, so a late, older one cannot undo a newer state. */
    lastEventAt: timestamp("last_event_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
);

/** Webhook event ids already handled, so a retried delivery is applied once. */
export const billingEvents = pgTable(
  "billing_events",
  {
    id: text("id").primaryKey(),
    type: text("type").notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("billing_events_received_idx").on(t.receivedAt)],
);
