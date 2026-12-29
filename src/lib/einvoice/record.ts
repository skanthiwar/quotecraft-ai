import { and, eq, inArray, isNotNull, ne } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { getBusinessProfile } from "@/lib/business/profile";
import { getClient } from "@/lib/clients/repo";
import { creditNoteContentSchema, invoiceContentSchema } from "@/lib/documents/schemas";
import { buildEinvoice, type EinvoiceBuild, type EinvoiceInput } from "./build";
import { IRN_SHAPE, type EinvoiceKind } from "./irn";

const { documents: d, einvoiceRecords: r, businessProfiles: bp } = schema;

export type StoredEinvoice = typeof r.$inferSelect;

/** The portal allows cancelling an IRN only within 24 hours of generating it. */
export const CANCEL_WINDOW_MS = 24 * 60 * 60 * 1000;
/** Invoices of businesses at Rs 10 crore and above must be reported within 30 days; we warn a few days before. */
export const REPORT_WARN_DAYS = 25;

export const cancelReasons = {
  "1": "Duplicate",
  "2": "Data entry mistake",
  "3": "Order cancelled",
  "4": "Other",
} as const;
export type CancelReason = keyof typeof cancelReasons;

// ---------------------------------------------------------------- the setting

export async function getEinvoiceEnabled(db: Pick<AppDb, "select">, workspaceId: string): Promise<boolean> {
  const [row] = await db.select({ on: bp.einvoiceEnabled }).from(bp).where(eq(bp.workspaceId, workspaceId)).limit(1);
  return row?.on ?? false;
}

export async function setEinvoiceEnabled(db: AppDb, workspaceId: string, enabled: boolean): Promise<void> {
  await db
    .insert(bp)
    .values({ workspaceId, einvoiceEnabled: enabled })
    .onConflictDoUpdate({ target: bp.workspaceId, set: { einvoiceEnabled: enabled, updatedAt: new Date() } });
}

// ---------------------------------------------------------------- reading

export async function getEinvoiceRecord(db: Pick<AppDb, "select">, workspaceId: string, documentId: string): Promise<StoredEinvoice | null> {
  const [row] = await db.select().from(r).where(and(eq(r.workspaceId, workspaceId), eq(r.documentId, documentId))).limit(1);
  return row ?? null;
}

/** An invoice or credit note with an IRN record (registered or cancelled) can no longer be edited. */
export async function isEinvoiceLocked(db: Pick<AppDb, "select">, workspaceId: string, documentId: string): Promise<boolean> {
  return (await getEinvoiceRecord(db, workspaceId, documentId)) !== null;
}

export const lockedMessage = "This document has an IRN from the e-invoice portal, so it is locked. To correct a mistake, cancel the IRN within 24 hours or issue a credit note.";
export const registeredCancelFirstMessage = "This document has an IRN. Cancel the IRN first (within 24 hours of getting it), then you can cancel the document.";

/** Everything the e-invoice builder needs for one saved document, read inside one workspace. Null when it is not an invoice or credit note. */
export async function loadEinvoiceInput(db: AppDb, workspaceId: string, documentId: string): Promise<{ kind: EinvoiceKind; input: EinvoiceInput; status: string; totalMinor: bigint | null } | null> {
  const [doc] = await db.select().from(d).where(and(eq(d.id, documentId), eq(d.workspaceId, workspaceId))).limit(1);
  if (!doc || (doc.type !== "invoice" && doc.type !== "credit_note")) return null;
  const kind: EinvoiceKind = doc.type;
  const content = (kind === "invoice" ? invoiceContentSchema : creditNoteContentSchema).safeParse(doc.content);
  if (!content.success) return null;
  const [profile, client] = await Promise.all([getBusinessProfile(db, workspaceId), doc.clientId ? getClient(db, workspaceId, doc.clientId) : null]);
  let preceding: EinvoiceInput["preceding"];
  if (kind === "credit_note") {
    const invoiceId = (content.data as { invoiceId: string }).invoiceId;
    const [inv] = await db.select({ number: d.number, content: d.content }).from(d).where(and(eq(d.id, invoiceId), eq(d.workspaceId, workspaceId))).limit(1);
    const parsed = inv ? invoiceContentSchema.safeParse(inv.content) : null;
    preceding = { number: inv?.number ?? null, date: parsed?.success ? (parsed.data.issueDate ?? null) : null };
  }
  const input: EinvoiceInput = {
    kind,
    number: doc.number,
    issueDate: content.data.issueDate ?? doc.createdAt.toISOString().slice(0, 10),
    currency: doc.currency,
    form: content.data.form,
    seller: { name: profile.businessName, gstin: profile.gstin, address: profile.address, city: profile.city, state: profile.state, pincode: profile.pincode, email: profile.email, phone: profile.phone },
    buyer: { name: client?.name ?? doc.clientName, gstin: client?.gstin ?? null, address: client?.address ?? null, city: client?.city ?? null, state: client?.state ?? null, pincode: client?.pincode ?? null, email: client?.email ?? null, phone: client?.phone ?? null },
    preceding,
  };
  return { kind, input, status: doc.status, totalMinor: doc.totalMinor };
}

export async function buildForDocument(db: AppDb, workspaceId: string, documentId: string): Promise<(EinvoiceBuild & { kind: EinvoiceKind; number: string | null; status: string }) | null> {
  const loaded = await loadEinvoiceInput(db, workspaceId, documentId);
  if (!loaded) return null;
  return { ...buildEinvoice(loaded.input), kind: loaded.kind, number: loaded.input.number, status: loaded.status };
}

// ---------------------------------------------------------------- pasted values

export interface PastedResult {
  irn: string;
  ackNo: string;
  ackDate: Date;
  signedQr: string;
}

/** The portal writes times as "2026-12-29 14:30:00" in Indian time. An ISO time with an offset is accepted too. */
function parseAckDate(text: string): Date | null {
  const t = text.trim();
  const plain = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/.exec(t);
  const date = plain ? new Date(`${plain[1]}T${plain[2]}+05:30`) : /^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})$/.test(t) ? new Date(t) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

export function parsePasted(raw: unknown): { ok: true; data: PastedResult } | { ok: false; error: string } {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const irn = str(o.irn).toLowerCase();
  if (!IRN_SHAPE.test(irn)) return { ok: false, error: "The IRN must be 64 letters and digits (0-9, a-f). Copy it exactly from the portal." };
  const ackNo = str(o.ackNo);
  if (!/^\d{1,15}$/.test(ackNo)) return { ok: false, error: "The acknowledgement number is digits only (up to 15)." };
  const ackDate = parseAckDate(str(o.ackDate));
  if (!ackDate) return { ok: false, error: "Enter the acknowledgement date and time like 2026-12-29 14:30:00." };
  if (ackDate.getTime() > Date.now() + 5 * 60_000) return { ok: false, error: "The acknowledgement time is in the future." };
  const signedQr = str(o.signedQr).replace(/\s+/g, "");
  if (signedQr.length < 100 || signedQr.length > 8000 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/.test(signedQr)) {
    return { ok: false, error: "The signed QR code should be the long text from the portal, made of three parts joined by dots. Copy all of it." };
  }
  return { ok: true, data: { irn, ackNo, ackDate, signedQr } };
}

/** The signed QR holds the invoice's key facts. We cannot check the portal's signature, but what it says must match this invoice. */
export function qrMismatch(signedQr: string, expected: { irn: string; number: string; total: string }): string | null {
  let payload: Record<string, unknown>;
  try {
    const mid = signedQr.split(".")[1];
    payload = JSON.parse(Buffer.from(mid, "base64url").toString("utf8"));
    if (!payload || typeof payload !== "object") throw new Error("shape");
  } catch {
    return "The signed QR code could not be read. Copy all of it from the portal.";
  }
  // The portal may wrap the facts in a "data" field (itself JSON text).
  if (typeof payload.data === "string") {
    try {
      payload = JSON.parse(payload.data);
    } catch {
      return "The signed QR code could not be read. Copy all of it from the portal.";
    }
  }
  if (typeof payload.Irn === "string" && payload.Irn.toLowerCase() !== expected.irn) return "The signed QR code is for a different IRN than the one you entered.";
  if (payload.DocNo !== undefined && String(payload.DocNo) !== expected.number) return `The signed QR code is for document ${String(payload.DocNo)}, not ${expected.number}.`;
  if (payload.TotInvVal !== undefined && Math.abs(Number(payload.TotInvVal) - Number(expected.total)) > 0.005) return `The signed QR code says the total is ${String(payload.TotInvVal)}, but this document's total is ${expected.total}.`;
  return null;
}

// ---------------------------------------------------------------- writing

export type RecordResult =
  | { ok: true }
  | { ok: false; reason: "not_found" | "off" | "not_issued" | "has_record" | "problems" | "mismatch" | "used"; message: string; problems?: string[] };

/** Saves what the portal returned. RULE: workspace-scoped; the IRN must be the one this document's own number, date and seller GSTIN produce. */
export async function recordIrn(db: AppDb, workspaceId: string, userId: string, documentId: string, pasted: PastedResult): Promise<RecordResult> {
  if (!(await getEinvoiceEnabled(db, workspaceId))) return { ok: false, reason: "off", message: "E-invoicing is switched off. Turn it on in Settings first." };
  const loaded = await loadEinvoiceInput(db, workspaceId, documentId);
  if (!loaded) return { ok: false, reason: "not_found", message: "Document not found." };
  if (loaded.status === "draft" || loaded.status === "void" || !loaded.input.number) return { ok: false, reason: "not_issued", message: "Only an issued document (marked Sent or Paid, with a number) can have an IRN." };
  if (await getEinvoiceRecord(db, workspaceId, documentId)) return { ok: false, reason: "has_record", message: "This document already has an IRN recorded." };

  const built = buildEinvoice(loaded.input);
  if (built.problems.length > 0 || !built.expectedIrn || !built.total) {
    return { ok: false, reason: "problems", message: "Fix the problems listed on this document first. The IRN can only be checked once the document is complete.", problems: built.problems };
  }
  if (pasted.irn !== built.expectedIrn) {
    return { ok: false, reason: "mismatch", message: `This IRN does not belong to ${loaded.input.number}. The IRN is worked out from your GSTIN, the financial year, the document type and the document number, and it does not match. Check you copied the IRN of this document.` };
  }
  const qr = qrMismatch(pasted.signedQr, { irn: pasted.irn, number: loaded.input.number, total: built.total });
  if (qr) return { ok: false, reason: "mismatch", message: qr };

  try {
    await db.insert(r).values({ workspaceId, documentId, irn: pasted.irn, ackNo: pasted.ackNo, ackDate: pasted.ackDate, signedQr: pasted.signedQr, enteredBy: userId });
  } catch (e) {
    if (/unique|duplicate/i.test(e instanceof Error ? `${e.message} ${String((e as { cause?: unknown }).cause ?? "")}` : "")) {
      return { ok: false, reason: "used", message: "This IRN or document already has a record." };
    }
    throw e;
  }
  return { ok: true };
}

export type CancelResult =
  | { ok: true }
  | { ok: false; reason: "not_found" | "already" | "too_late"; message: string };

/** Records that the IRN was cancelled on the portal. The portal allows that only within 24 hours of getting the IRN. */
export async function cancelIrn(db: AppDb, workspaceId: string, documentId: string, reason: CancelReason, remarks: string, now: Date = new Date()): Promise<CancelResult> {
  const rec = await getEinvoiceRecord(db, workspaceId, documentId);
  if (!rec) return { ok: false, reason: "not_found", message: "This document has no IRN." };
  if (rec.status === "cancelled") return { ok: false, reason: "already", message: "This IRN is already recorded as cancelled." };
  if (now.getTime() - rec.ackDate.getTime() > CANCEL_WINDOW_MS) {
    return { ok: false, reason: "too_late", message: "The portal only allows cancelling an IRN within 24 hours of getting it. Issue a credit note instead." };
  }
  const rows = await db
    .update(r)
    .set({ status: "cancelled", cancelReason: reason, cancelRemarks: remarks.slice(0, 100) || null, cancelledAt: now })
    .where(and(eq(r.id, rec.id), eq(r.workspaceId, workspaceId), eq(r.status, "registered")))
    .returning({ id: r.id });
  return rows.length ? { ok: true } : { ok: false, reason: "already", message: "This IRN is already recorded as cancelled." };
}

// ---------------------------------------------------------------- list badges

export type IrnBadge = "registered" | "cancelled" | "needed";

/**
 * For a page of invoices or credit notes: "registered" / "cancelled" where an IRN is recorded, and "needed" for an issued rupee document to a
 * client with a GSTIN that has none yet. Empty when the e-invoice tools are off. RULE: workspace-scoped.
 */
export async function irnBadges(db: AppDb, workspaceId: string, docs: { id: string; type: string; status: string; currency: string | null }[]): Promise<Record<string, IrnBadge>> {
  if (docs.length === 0 || !(await getEinvoiceEnabled(db, workspaceId))) return {};
  const ids = docs.filter((x) => x.type === "invoice" || x.type === "credit_note").map((x) => x.id);
  if (ids.length === 0) return {};
  const out: Record<string, IrnBadge> = {};
  const recs = await db.select({ documentId: r.documentId, status: r.status }).from(r).where(and(eq(r.workspaceId, workspaceId), inArray(r.documentId, ids)));
  for (const x of recs) out[x.documentId] = x.status;
  const open = docs.filter((x) => ids.includes(x.id) && !out[x.id] && (x.status === "sent" || x.status === "paid") && x.currency === "INR").map((x) => x.id);
  if (open.length) {
    const b2b = await db
      .select({ id: d.id })
      .from(d)
      .innerJoin(schema.clients, eq(schema.clients.id, d.clientId))
      .where(and(eq(d.workspaceId, workspaceId), inArray(d.id, open), isNotNull(schema.clients.gstin), ne(schema.clients.gstin, "")));
    for (const x of b2b) out[x.id] = "needed";
  }
  return out;
}
