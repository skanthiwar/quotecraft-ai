import type { DocumentType } from "@/db/schema/documents";
import { computeQuoteForm, type FieldErrors } from "@/lib/quotation/compute-form";
import { saveDocumentSchema } from "./schemas";

export interface PreparedDocument {
  type: DocumentType;
  title: string;
  clientName: string;
  clientId: string | null;
  currency: string | null;
  totalMinor: bigint | null;
  content: unknown;
}

export type PrepareResult =
  | { ok: true; doc: PreparedDocument }
  | { ok: false; error: string; details?: unknown };

/**
 * Turns an untrusted request body into the exact fields to store.
 * The browser sends only what the user typed. The total is computed HERE with
 * the money engine; anything the browser claims about totals is ignored
 * (the schema strips unknown fields) and could never be stored.
 */
export function prepareDocument(input: unknown): PrepareResult {
  const parsed = saveDocumentSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Something in the form is not valid. Please check your entries and try again.", details: parsed.error.flatten() };
  const data = parsed.data;

  if (data.type === "quotation") {
    const outcome = computeQuoteForm(data.form);
    if (!outcome.ok) {
      return { ok: false, error: "Some amounts are not valid numbers. Please check the highlighted fields.", details: outcome.errors satisfies FieldErrors };
    }
    if (data.issueDate && data.validUntil && data.validUntil < data.issueDate) {
      return { ok: false, error: "“Valid until” cannot be before the issue date" };
    }
    const content = {
      issueDate: data.issueDate,
      validUntil: data.validUntil ?? null,
      clientName: data.clientName,
      title: data.title,
      notes: data.notes,
      form: data.form,
    };
    return {
      ok: true,
      doc: {
        type: "quotation",
        title: data.title.trim(),
        clientName: data.clientName,
        clientId: data.clientId ?? null,
        currency: data.form.currency,
        totalMinor: outcome.result.total,
        content,
      },
    };
  }

  if (data.type === "credit_note") {
    const outcome = computeQuoteForm(data.form);
    if (!outcome.ok) {
      return { ok: false, error: "Some amounts are not valid numbers. Please check the highlighted fields.", details: outcome.errors satisfies FieldErrors };
    }
    return {
      ok: true,
      doc: {
        type: "credit_note",
        title: data.title.trim(),
        clientName: data.clientName,
        clientId: data.clientId ?? null,
        currency: data.form.currency,
        totalMinor: outcome.result.total,
        content: {
          issueDate: data.issueDate,
          reference: data.reference?.trim() || undefined,
          invoiceId: data.invoiceId,
          clientName: data.clientName,
          title: data.title,
          notes: data.notes,
          form: data.form,
        },
      },
    };
  }

  if (data.type === "invoice") {
    const outcome = computeQuoteForm(data.form);
    if (!outcome.ok) {
      return { ok: false, error: "Some amounts are not valid numbers. Please check the highlighted fields.", details: outcome.errors satisfies FieldErrors };
    }
    if (data.issueDate && data.dueDate && data.dueDate < data.issueDate) {
      return { ok: false, error: "The due date cannot be before the invoice date" };
    }
    return {
      ok: true,
      doc: {
        type: "invoice",
        title: data.title.trim(),
        clientName: data.clientName,
        clientId: data.clientId ?? null,
        currency: data.form.currency,
        totalMinor: outcome.result.total,
        content: {
          issueDate: data.issueDate,
          dueDate: data.dueDate ?? null,
          reference: data.reference?.trim() || undefined,
          clientName: data.clientName,
          title: data.title,
          notes: data.notes,
          form: data.form,
        },
      },
    };
  }

  const content = { clientName: data.clientName, title: data.title, sections: data.sections };
  return {
    ok: true,
    doc: {
      type: "proposal",
      title: data.title.trim(),
      clientName: data.clientName,
      clientId: data.clientId ?? null,
      currency: null,
      totalMinor: null,
      content,
    },
  };
}
