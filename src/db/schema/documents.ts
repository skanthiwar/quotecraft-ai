import { bigint, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { clients } from "./clients";
import { workspaces } from "./workspace";

export const documentTypes = ["quotation", "proposal", "invoice", "credit_note"] as const;
export type DocumentType = (typeof documentTypes)[number];
/** Numbered series kept in `document_counters`: one per kind of document, plus payment receipts. */
export const counterTypes = [...documentTypes, "receipt"] as const;
export type CounterType = (typeof counterTypes)[number];

/** Templates exist for quotations and proposals only. */
export const templateTypes = ["quotation", "proposal"] as const;
export type TemplateType = (typeof templateTypes)[number];

/**
 * Set by the user by hand. "Expired" (quotations) and "Overdue" (invoices) are never stored: they are
 * derived from the valid-until / due date. accepted and rejected belong to quotations and proposals;
 * paid and void belong to invoices (see lib/documents/status.ts).
 */
export const documentStatuses = ["draft", "sent", "accepted", "rejected", "paid", "void"] as const;
export type StoredStatus = (typeof documentStatuses)[number];

/**
 * Saved quotations and proposals. Every row belongs to a WORKSPACE, and every
 * query must filter by it (see lib/documents/repo.ts).
 *
 * `content` holds what the user typed (all strings). `total_minor` is computed
 * by the SERVER with the money engine when saving, never taken from the browser,
 * so lists and the dashboard can show totals without recalculating.
 * `status` is changed manually by the user. There is no "viewed" status because nothing tracks views.
 */
export const documents = pgTable(
  "documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    type: text("type", { enum: documentTypes }).notNull(),
    // Human-readable number such as QT-2026-0007. Assigned by the server on save; unique per workspace.
    number: text("number"),
    status: text("status", { enum: documentStatuses }).notNull().default("draft"),
    statusChangedAt: timestamp("status_changed_at", { withTimezone: true }),
    title: text("title").notNull().default(""),
    // The name as it was when the document was written (never changes if the client is renamed later).
    clientName: text("client_name").notNull().default(""),
    // Optional link to a saved client. Deleting the client keeps the document.
    clientId: uuid("client_id").references(() => clients.id, { onDelete: "set null" }),
    currency: text("currency"), // quotations only
    totalMinor: bigint("total_minor", { mode: "bigint" }), // quotations only, in paise/cents
    content: jsonb("content").notNull(),
    createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("documents_workspace_type_updated_idx").on(t.workspaceId, t.type, t.updatedAt),
    index("documents_client_idx").on(t.clientId),
    uniqueIndex("documents_workspace_number_uniq").on(t.workspaceId, t.number),
  ],
);

/**
 * The last number handed out, per workspace, document type and year. Incremented
 * atomically inside the same transaction that saves the document, so two saves
 * at the same moment can never receive the same number.
 */
export const documentCounters = pgTable(
  "document_counters",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    type: text("type", { enum: counterTypes }).notNull(),
    year: integer("year").notNull(),
    last: integer("last").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.type, t.year] })],
);
