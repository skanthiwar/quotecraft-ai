import { bigint, date, index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { documents } from "./documents";
import { workspaces } from "./workspace";

export const paymentMethods = ["bank_transfer", "upi", "cash", "cheque", "card", "other"] as const;
export type PaymentMethod = (typeof paymentMethods)[number];

/**
 * Money received against an invoice. The invoice's balance is its total minus the sum of these rows, so
 * the balance is always derived, never stored. Workspace-scoped like everything else; deleting the invoice
 * deletes its payments. `receipt_number` (RCT-<year>-0001) is unique per workspace and never reused.
 * Amounts are minor units (paise) in the invoice's own currency.
 */
export const payments = pgTable(
  "payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    receiptNumber: text("receipt_number").notNull(),
    amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
    paidOn: date("paid_on", { mode: "string" }).notNull(),
    method: text("method", { enum: paymentMethods }).notNull(),
    note: text("note").notNull().default(""),
    createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("payments_document_idx").on(t.workspaceId, t.documentId, t.paidOn),
    uniqueIndex("payments_workspace_receipt_uniq").on(t.workspaceId, t.receiptNumber),
  ],
);
