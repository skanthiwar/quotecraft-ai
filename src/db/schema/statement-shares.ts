import { boolean, date, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { clients } from "./clients";
import { workspaces } from "./workspace";

/**
 * A private link to ONE client's statement of account for a fixed period and currency, for the owner to send to
 * that client. Anyone holding it can read that statement and download its PDF, nothing else in the account.
 *
 * The period is fixed when the link is made, so the owner decides exactly what the client sees. The figures
 * themselves are always read fresh from the saved invoices, credit notes and payments, so a payment recorded
 * later shows up. `token` is 32 random bytes (43 characters of base64url), the only key to the page. One row per
 * client + currency + period; making the link again replaces the token (the old address stops working) and resets
 * the counts. "Turn off" keeps the row with `active` false. View counts are real, like document links: bumped by
 * the opened page itself in a browser, never by a link-preview robot or the owner's own signed-in visit.
 * Deleting the client deletes its links.
 */
export const statementShares = pgTable(
  "statement_shares",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    currency: text("currency").notNull(),
    fromDate: date("from_date", { mode: "string" }).notNull(),
    toDate: date("to_date", { mode: "string" }).notNull(),
    token: text("token").notNull(),
    active: boolean("active").notNull().default(true),
    viewCount: integer("view_count").notNull().default(0),
    firstViewedAt: timestamp("first_viewed_at", { withTimezone: true }),
    lastViewedAt: timestamp("last_viewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("statement_shares_token_uniq").on(t.token),
    uniqueIndex("statement_shares_period_uniq").on(t.clientId, t.currency, t.fromDate, t.toDate),
    index("statement_shares_workspace_idx").on(t.workspaceId),
  ],
);
