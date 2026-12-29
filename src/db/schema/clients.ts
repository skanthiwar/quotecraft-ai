import { index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { workspaces } from "./workspace";

/** A customer of the business. Belongs to a WORKSPACE; every query must filter by it. */
export const clients = pgTable(
  "clients",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    email: text("email"),
    phone: text("phone"),
    gstin: text("gstin"),
    address: text("address"),
    city: text("city"),
    state: text("state"),
    pincode: text("pincode"),
    notes: text("notes"),
    /** The currency new documents for this client start in. Null means rupees. */
    currency: text("currency"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("clients_workspace_name_idx").on(t.workspaceId, t.name)],
);
