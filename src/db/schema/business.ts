import { boolean, customType, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { workspaces } from "./workspace";

/** PostgreSQL bytea <-> Node Buffer (the drivers return Buffer or Uint8Array; we normalise on read). */
const bytea = customType<{ data: Buffer; driverData: Buffer | Uint8Array }>({
  dataType: () => "bytea",
  toDriver: (value) => value,
  fromDriver: (value) => Buffer.from(value),
});

/**
 * One business profile per workspace (workspace_id is the primary key, so a
 * second row for the same workspace is impossible). The logo lives in the
 * same row: it is capped at 256 KB (see lib/business/logo.ts), which keeps the
 * setup simple and the data private to the workspace.
 */
export const businessProfiles = pgTable("business_profiles", {
  workspaceId: uuid("workspace_id")
    .primaryKey()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  businessName: text("business_name").notNull().default(""),
  gstin: text("gstin"),
  address: text("address"),
  city: text("city"),
  state: text("state"),
  pincode: text("pincode"),
  email: text("email"),
  phone: text("phone"),
  website: text("website"),
  // Printed on every quotation PDF (e.g. bank / UPI details, standard terms).
  paymentDetails: text("payment_details"),
  // UPI address for the "Pay by UPI" button and QR on shared invoices. Null = none.
  upiId: text("upi_id"),
  defaultTerms: text("default_terms"),
  logoData: bytea("logo_data"),
  logoMime: text("logo_mime"),
  logoUpdatedAt: timestamp("logo_updated_at", { withTimezone: true }),
  // Shows the e-invoice (IRN) tools. Off unless the business says it must issue e-invoices (usually turnover above Rs 5 crore).
  einvoiceEnabled: boolean("einvoice_enabled").notNull().default(false),
  // The business's own colour on what its clients see (PDFs, shared pages, emails to clients), "#RRGGBB". Null = the QuoteCraft charcoal.
  accentColor: text("accent_color"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
