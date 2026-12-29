import { bigint, boolean, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { documents } from "./documents";
import { payments } from "./payments";
import { workspaces } from "./workspace";

/**
 * The owner's OWN Razorpay account, so a client can pay an invoice online and the money goes straight to the owner (QuoteCraft never
 * holds it). One row per workspace. The two secrets are stored ENCRYPTED (AES-256-GCM, key from the server's GATEWAY_ENCRYPTION_KEY),
 * never returned to the browser after they are saved and never written to logs. `hook_token` is the random part of this owner's webhook
 * address, so the address cannot be guessed from a workspace id. Deleted with the workspace.
 */
export const paymentGateways = pgTable("payment_gateways", {
  workspaceId: uuid("workspace_id")
    .primaryKey()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  provider: text("provider", { enum: ["razorpay"] }).notNull().default("razorpay"),
  keyId: text("key_id").notNull(),
  keySecretEnc: text("key_secret_enc").notNull(),
  webhookSecretEnc: text("webhook_secret_enc").notNull(),
  hookToken: text("hook_token").notNull().unique(),
  mode: text("mode", { enum: ["test", "live"] }).notNull(),
  /** Off = the Pay now button is hidden, but a payment already started can still be recorded when it completes. */
  enabled: boolean("enabled").notNull().default(true),
  /** OFF unless the owner switches it on: email the client a receipt (to their SAVED address) when an online payment is recorded. */
  autoReceipt: boolean("auto_receipt").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const gatewayPaymentStatuses = ["created", "paid", "needs_review", "resolved", "cancelled", "expired"] as const;
export type GatewayPaymentStatus = (typeof gatewayPaymentStatuses)[number];

/**
 * One online payment attempt: a Razorpay payment link made for an invoice's balance. `paid` means Razorpay's signed message said so
 * AND the amount matched, and a real payment row was recorded (`payment_id`). `needs_review` means money may have arrived but could not
 * be recorded safely (the invoice was settled meanwhile, or the amount differed): the owner decides, and `resolved` means they did
 * (refunded it, or recorded it by hand). Workspace-scoped.
 */
export const gatewayPayments = pgTable(
  "gateway_payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    /** Razorpay's payment link id (plink_...). Unique: one row per link. */
    linkId: text("link_id").notNull().unique(),
    /** Our own reference sent to Razorpay and echoed back. */
    referenceId: text("reference_id").notNull().unique(),
    shortUrl: text("short_url").notNull(),
    amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
    currency: text("currency").notNull().default("INR"),
    status: text("status", { enum: gatewayPaymentStatuses }).notNull().default("created"),
    /** Razorpay's payment id (pay_...), once paid. */
    razorpayPaymentId: text("razorpay_payment_id"),
    /** Plain-words note for the owner when something needs a look. */
    note: text("note").notNull().default(""),
    recordedPaymentId: uuid("recorded_payment_id").references(() => payments.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
  },
  (t) => [index("gateway_payments_doc_idx").on(t.workspaceId, t.documentId, t.createdAt)],
);
