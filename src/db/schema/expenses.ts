import { sql } from "drizzle-orm";
import { bigint, boolean, customType, date, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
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

/** PostgreSQL bytea <-> Node Buffer, same helper as the logo column (the drivers return Buffer or Uint8Array; we normalise on read). */
const bytea = customType<{ data: Buffer; driverData: Buffer | Uint8Array }>({
  dataType: () => "bytea",
  toDriver: (value) => value,
  fromDriver: (value) => Buffer.from(value),
});

export const expenseFrequencies = ["monthly", "quarterly", "yearly"] as const;
export type ExpenseFrequency = (typeof expenseFrequencies)[number];

/**
 * A repeat schedule for an expense the owner pays again and again (rent, a subscription). It NEVER adds an expense by itself:
 * when a date is due, the Expenses page lists it and the owner taps Add (the amount can be changed first) or Skip. `next_due_date`
 * is the oldest date not yet added or skipped; Add and Skip work on that date only, in order. Dates are counted from
 * `start_date`, so a schedule that began on the 31st keeps landing on the last day of shorter months. Workspace-scoped.
 */
export const recurringExpenses = pgTable(
  "recurring_expenses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    frequency: text("frequency", { enum: expenseFrequencies }).notNull(),
    startDate: date("start_date", { mode: "string" }).notNull(),
    nextDueDate: date("next_due_date", { mode: "string" }).notNull(),
    endDate: date("end_date", { mode: "string" }),
    active: boolean("active").notNull().default(true),
    // The expense this schedule makes: the same fields as an expense, typed once.
    amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
    gstMinor: bigint("gst_minor", { mode: "bigint" }).notNull().default(sql`0`),
    category: text("category", { enum: expenseCategories }).notNull(),
    vendor: text("vendor").notNull().default(""),
    vendorGstin: text("vendor_gstin"),
    method: text("method", { enum: paymentMethods }).notNull(),
    note: text("note").notNull().default(""),
    clientId: uuid("client_id").references(() => clients.id, { onDelete: "set null" }),
    createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("recurring_expenses_workspace_idx").on(t.workspaceId, t.active, t.nextDueDate)],
);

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
    /**
     * What the bill said, when it was in another currency (typed by the owner, never converted and never added to any total).
     * The rupee `amount_minor` above stays the truth: it is what left the bank. Both or neither.
     */
    originalCurrency: text("original_currency"),
    originalMinor: bigint("original_minor", { mode: "bigint" }),
    /** Set when the owner added this from a repeat schedule: which schedule and which due date. One expense per pair. */
    recurringId: uuid("recurring_id").references(() => recurringExpenses.id, { onDelete: "set null" }),
    recurringFor: date("recurring_for", { mode: "string" }),
    createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("expenses_workspace_date_idx").on(t.workspaceId, t.spentOn),
    uniqueIndex("expenses_recurring_once_idx").on(t.recurringId, t.recurringFor),
  ],
);

/**
 * The bill (photo or PDF) kept with one expense, one per expense. Stored here, in a table of its own, so listing expenses never loads
 * image bytes. The type is read from the file's first bytes (see lib/expenses/bill.ts), never from the name. Deleted with the expense.
 */
export const expenseBills = pgTable(
  "expense_bills",
  {
    expenseId: uuid("expense_id")
      .primaryKey()
      .references(() => expenses.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    mime: text("mime").notNull(),
    fileName: text("file_name").notNull().default(""),
    sizeBytes: integer("size_bytes").notNull(),
    data: bytea("data").notNull(),
    uploadedByUserId: text("uploaded_by_user_id").references(() => user.id, { onDelete: "set null" }),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("expense_bills_workspace_idx").on(t.workspaceId)],
);
