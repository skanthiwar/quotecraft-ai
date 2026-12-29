import { index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { documents } from "./documents";
import { workspaces } from "./workspace";

export const einvoiceStatuses = ["registered", "cancelled"] as const;
export type EinvoiceStatus = (typeof einvoiceStatuses)[number];

/**
 * What the government e-invoice portal (IRP) answered for one invoice or credit note: the IRN, the acknowledgement and the signed QR.
 * The owner pastes these in after uploading the invoice file to the portal. One row per document: once an IRN exists (even a cancelled one)
 * the document is locked, because the portal's copy must keep matching ours and a cancelled IRN can never be reissued for the same number.
 */
export const einvoiceRecords = pgTable(
  "einvoice_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    /** 64 hex characters. */
    irn: text("irn").notNull(),
    ackNo: text("ack_no").notNull(),
    /** The portal's acknowledgement time. */
    ackDate: timestamp("ack_date", { withTimezone: true }).notNull(),
    /** The signed QR text the portal returned (a signed token); printed as a QR code on the PDF. */
    signedQr: text("signed_qr").notNull(),
    status: text("status", { enum: einvoiceStatuses }).notNull().default("registered"),
    cancelReason: text("cancel_reason"),
    cancelRemarks: text("cancel_remarks"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    enteredBy: text("entered_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("einvoice_records_document_uniq").on(t.documentId),
    uniqueIndex("einvoice_records_workspace_irn_uniq").on(t.workspaceId, t.irn),
    index("einvoice_records_workspace_idx").on(t.workspaceId),
  ],
);

export type EinvoiceRecord = typeof einvoiceRecords.$inferSelect;
