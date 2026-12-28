import { bigint, date, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { documents } from "./documents";
import { payments } from "./payments";
import { workspaces } from "./workspace";

/**
 * "I have paid": a client's own notice, from the invoice's private link, that they paid. It is only a CLAIM. QuoteCraft cannot see
 * a UPI or bank payment, so nothing becomes Paid and no payment is recorded until the owner checks their account and confirms.
 * `amount_minor` and `currency` are what the client said, kept as typed (the server only checks it is above zero and not more than
 * the balance). Status: "pending" (waiting for the owner), "recorded" (the owner confirmed it and a real payment was made; `payment_id`
 * points at it, set to null if that payment is later deleted) or "dismissed" (the owner says it did not arrive). A pending claim
 * pauses reminders for that invoice for a few days. Workspace-scoped; deleted with the invoice or workspace.
 */
export const paymentClaims = pgTable(
  "payment_claims",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    /** The name the client typed. Plain text, never trusted as an identity. */
    payerName: text("payer_name").notNull(),
    amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
    currency: text("currency").notNull(),
    paidOn: date("paid_on", { mode: "string" }).notNull(),
    /** A bank or UPI reference (UTR) the client typed; may be empty. */
    reference: text("reference").notNull().default(""),
    status: text("status", { enum: ["pending", "recorded", "dismissed"] }).notNull().default("pending"),
    paymentId: uuid("payment_id").references(() => payments.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [index("payment_claims_doc_idx").on(t.workspaceId, t.documentId, t.status)],
);
