import { z } from "zod";
import { isValidIsoDate } from "@/lib/dates";
import { CURRENCY_CODES } from "@/lib/money/currencies";
import { LIMITS } from "@/lib/proposal/sections";

const text = (max: number) => z.string().max(max);

/** The quotation form exactly as the browser holds it (all strings). Shared by saving and PDF export. */
export const quoteFormSchema = z.object({
  currency: z.enum(CURRENCY_CODES),
  lines: z
    .array(z.object({ id: text(64), description: text(500), quantity: text(20), unitPrice: text(20), hsn: text(8).optional(), unit: text(8).optional(), taxRate: text(10).optional() }))
    .min(1)
    .max(100),
  discountKind: z.enum(["none", "percent", "fixed"]),
  discountValue: text(20),
  taxKind: z.enum(["none", "gst_intra", "gst_inter"]),
  gstRatePercent: text(10),
  /** Foreign-currency documents: a plain line printed under the totals (e.g. the export / LUT wording). Never affects amounts. */
  taxNote: text(200).optional(),
  /** Foreign-currency documents: rupees for one unit, as the owner typed it ("83.25"), and the date it applies to. Their own input. */
  fxRate: text(12).optional(),
  fxDate: text(10).optional(),
});

export const proposalSectionsSchema = z
  .array(z.object({ id: text(64), heading: text(LIMITS.heading), body: text(LIMITS.body) }))
  .max(LIMITS.sections);

// Saving is lenient about blanks (a draft may be unfinished) but strict about sizes and shapes.
const isoDate = z.string().refine(isValidIsoDate, "Enter a valid date");

export const quotationContentSchema = z.object({
  // Optional so quotations saved before dates were editable still load.
  issueDate: isoDate.optional(),
  validUntil: isoDate.nullable().optional(),
  clientId: z.uuid().nullable().optional(),
  clientName: text(120).trim(),
  title: text(160),
  notes: text(2000),
  form: quoteFormSchema,
});

/** An invoice is a quotation-shaped document with a due date instead of an expiry, and an optional reference. */
export const invoiceContentSchema = z.object({
  issueDate: isoDate.optional(),
  dueDate: isoDate.nullable().optional(),
  /** e.g. "Quotation QT-2026-0007": printed under the title when the invoice was created from one. */
  reference: text(60).optional(),
  clientId: z.uuid().nullable().optional(),
  clientName: text(120).trim(),
  title: text(160),
  notes: text(2000),
  form: quoteFormSchema,
});

/** A credit note reduces an invoice: same shape as an invoice, tied to it by id, with the reason in `notes`. */
export const creditNoteContentSchema = z.object({
  issueDate: isoDate.optional(),
  /** The invoice it adjusts, e.g. "Invoice INV-2026-0007" (printed). `invoiceId` is the real link. */
  reference: text(60).optional(),
  invoiceId: z.uuid(),
  clientId: z.uuid().nullable().optional(),
  clientName: text(120).trim(),
  title: text(160),
  notes: text(2000),
  form: quoteFormSchema,
});

export const proposalContentSchema = z.object({
  clientId: z.uuid().nullable().optional(),
  clientName: text(120).trim(),
  title: text(160),
  sections: proposalSectionsSchema,
});

export const saveDocumentSchema = z.discriminatedUnion("type", [
  quotationContentSchema.extend({ type: z.literal("quotation") }),
  proposalContentSchema.extend({ type: z.literal("proposal") }),
  invoiceContentSchema.extend({ type: z.literal("invoice") }),
  creditNoteContentSchema.extend({ type: z.literal("credit_note") }),
]);

export type QuotationContent = z.infer<typeof quotationContentSchema>;
export type CreditNoteContent = z.infer<typeof creditNoteContentSchema>;
export type InvoiceContent = z.infer<typeof invoiceContentSchema>;
export type ProposalContent = z.infer<typeof proposalContentSchema>;
