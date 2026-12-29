import { sql } from "drizzle-orm";
import { bigint, date, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { clients } from "./clients";
import { paymentMethods } from "./payments";
import { workspaces } from "./workspace";

export const expenseCategories = [
  "software",
  "internet_phone",
  "travel",
  "rent_office",
  "contractors",
  "professional_fees",
  "marketing",
  "equipment",
  "bank_charges",
  "other",
] as const;
export type ExpenseCategory = (typeof expenseCategories)[number];

/**
 * Money the owner spent on the business. Rupees only. `amount_minor` is what left the bank (paise);
 * `gst_minor` is the GST part of it, typed by the owner from the bill (never calculated), and never more
 * than the amount. Workspace-scoped like everything else. A client link is optional and is cleared, not
 * cascaded, when the client is deleted.
 */
export const expenses = pgTable(
  "expenses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    spentOn: date("spent_on", { mode: "string" }).notNull(),
    amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
    gstMinor: bigint("gst_minor", { mode: "bigint" }).notNull().default(sql`0`),
    category: text("category", { enum: expenseCategories }).notNull(),
    vendor: text("vendor").notNull().default(""),
    vendorGstin: text("vendor_gstin"),
    billNumber: text("bill_number").notNull().default(""),
    method: text("method", { enum: paymentMethods }).notNull(),
    note: text("note").notNull().default(""),
    clientId: uuid("client_id").references(() => clients.id, { onDelete: "set null" }),
    createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("expenses_workspace_date_idx").on(t.workspaceId, t.spentOn)],
);
