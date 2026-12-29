import { boolean, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { clients } from "./clients";
import { workspaces } from "./workspace";

/**
 * A private link to ONE client's page of documents ("Your documents from <business>"): their current quotations,
 * invoices and credit notes in one place. Anyone holding the link can see that client's issued documents and
 * balances, nothing else in the account. One row per client; making the link again replaces the token (the old
 * address stops working at once) and resets the counts. "Turn off" keeps the row with `active` false.
 *
 * The page only LISTS documents. Opening one goes through that document's own share link (and so through the same
 * accept, "I have paid" and Pay now checks as ever). View counts are real, like document links: bumped by the opened
 * page itself in a browser, never by a link-preview robot or the owner's own signed-in visit.
 * Deleting the client deletes its portal.
 */
export const clientPortals = pgTable(
  "client_portals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    token: text("token").notNull(),
    active: boolean("active").notNull().default(true),
    viewCount: integer("view_count").notNull().default(0),
    firstViewedAt: timestamp("first_viewed_at", { withTimezone: true }),
    lastViewedAt: timestamp("last_viewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("client_portals_token_uniq").on(t.token),
    uniqueIndex("client_portals_client_uniq").on(t.clientId),
    index("client_portals_workspace_idx").on(t.workspaceId),
  ],
);
