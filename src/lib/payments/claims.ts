import { and, desc, eq, gte, sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import type { PaymentMethod } from "@/db/schema/payments";
import { addDays, isValidIsoDate, todayIst } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { TOKEN_FORMAT } from "@/lib/share/repo";
import { unpaidInvoices } from "@/lib/reports/overdue";
import { recordPayment } from "./repo";
import { parsePaymentAmount } from "./schemas";

const { paymentClaims: c, shareLinks: s, documents: d } = schema;

/** A pending notice pauses reminders for this many days, so a client who says they paid is not chased, but an ignored notice cannot silence reminders for ever. */
export const CLAIM_PAUSE_DAYS = 7;
/** At most this many notices waiting on one invoice: a stuck or spammed link cannot pile up rows. */
export const MAX_PENDING = 3;
/** A payment date older than this is almost certainly a typing mistake. */
const MAX_AGE_DAYS = 400;

export type ClaimStatus = "pending" | "recorded" | "dismissed";
export type PaymentClaim = typeof c.$inferSelect;

export interface ClaimInput {
  name: string;
  amountMinor: bigint;
  paidOn: string;
  reference: string;
}

export type ClaimFailure = "not_found" | "not_invoice" | "owner" | "not_open" | "paid" | "bad_amount" | "too_much" | "bad_date" | "too_many";

export type ClaimResult =
  | { ok: true; claim: { id: string }; invoice: { workspaceId: string; id: string; number: string | null; clientName: string; currency: string } }
  | { ok: false; reason: ClaimFailure; balance?: string };

/**
 * Saves a client's "I have paid" notice for an invoice they opened from its private link. It is ONLY a claim: it records nothing
 * as paid. The balance is worked out here from saved payments and credit notes, never taken from the browser, and the client's
 * amount must be above zero and not more than it. The owner's own signed-in visit is refused so previewing the link can never
 * file a notice. RULE: everything but the token is read from the database.
 */
export async function submitPaymentClaim(db: AppDb, token: string, input: ClaimInput, ownWorkspaceId: string | null, today = todayIst()): Promise<ClaimResult> {
  if (!TOKEN_FORMAT.test(token)) return { ok: false, reason: "not_found" };
  const [link] = await db.select({ workspaceId: s.workspaceId, documentId: s.documentId }).from(s).where(and(eq(s.token, token), eq(s.active, true))).limit(1);
  if (!link) return { ok: false, reason: "not_found" };
  const [doc] = await db
    .select({ id: d.id, type: d.type, number: d.number, status: d.status, clientName: d.clientName, currency: d.currency })
    .from(d)
    .where(and(eq(d.id, link.documentId), eq(d.workspaceId, link.workspaceId)))
    .limit(1);
  if (!doc || doc.status === "draft" || doc.status === "void") return { ok: false, reason: "not_found" };
  if (doc.type !== "invoice") return { ok: false, reason: "not_invoice" };
  if (ownWorkspaceId && ownWorkspaceId === link.workspaceId) return { ok: false, reason: "owner" };
  if (doc.status === "paid") return { ok: false, reason: "paid" };
  if (doc.status !== "sent" || !doc.currency) return { ok: false, reason: "not_open" };

  const owed = (await unpaidInvoices(db, link.workspaceId, today)).currencies.flatMap((b) => b.rows).find((x) => x.id === doc.id);
  if (!owed) return { ok: false, reason: "paid" };
  if (input.amountMinor <= 0n) return { ok: false, reason: "bad_amount" };
  if (input.amountMinor > owed.balanceMinor) return { ok: false, reason: "too_much", balance: formatMoney(owed.balanceMinor, doc.currency) };
  if (!isValidIsoDate(input.paidOn) || input.paidOn > today || input.paidOn < addDays(today, -MAX_AGE_DAYS)) return { ok: false, reason: "bad_date" };

  const [pending] = await db.select({ n: sql<number>`count(*)::int` }).from(c).where(and(eq(c.workspaceId, link.workspaceId), eq(c.documentId, doc.id), eq(c.status, "pending")));
  if ((pending?.n ?? 0) >= MAX_PENDING) return { ok: false, reason: "too_many" };

  const [row] = await db
    .insert(c)
    .values({ workspaceId: link.workspaceId, documentId: doc.id, payerName: input.name, amountMinor: input.amountMinor, currency: doc.currency, paidOn: input.paidOn, reference: input.reference })
    .returning({ id: c.id });
  return { ok: true, claim: row, invoice: { workspaceId: link.workspaceId, id: doc.id, number: doc.number, clientName: doc.clientName, currency: doc.currency } };
}

/** Notices on one invoice, newest first. RULE: workspace-scoped. */
export async function listClaims(db: AppDb, workspaceId: string, documentId: string, limit = 10): Promise<PaymentClaim[]> {
  return db.select().from(c).where(and(eq(c.workspaceId, workspaceId), eq(c.documentId, documentId))).orderBy(desc(c.createdAt)).limit(limit);
}

/** True when a notice has been waiting for the owner for less than the pause. Used to hold back reminders. RULE: workspace-scoped. */
export async function hasRecentPendingClaim(db: AppDb, workspaceId: string, documentId: string, now = new Date()): Promise<boolean> {
  const since = new Date(now.getTime() - CLAIM_PAUSE_DAYS * 86_400_000);
  const [row] = await db.select({ id: c.id }).from(c).where(and(eq(c.workspaceId, workspaceId), eq(c.documentId, documentId), eq(c.status, "pending"), gte(c.createdAt, since))).limit(1);
  return !!row;
}

export type ResolveFailure = "not_found" | "already_done" | "not_recorded";
export type ResolveResult = { ok: true } | { ok: false; reason: ResolveFailure; message: string };

const MESSAGES: Record<ResolveFailure, string> = {
  not_found: "Payment notice not found",
  already_done: "That notice has already been dealt with.",
  not_recorded: "We could not record that payment.",
};

/**
 * The owner confirms the money arrived: a real payment is recorded for the amount and date the client gave (through the same code
 * as a payment entered by hand, so the balance, receipt number and Paid status all follow), and the notice is marked recorded.
 * The notice is claimed first in one atomic update, so a double click cannot record two payments; if recording fails the notice goes
 * back to waiting. RULE: workspace-scoped.
 */
export async function recordClaim(db: AppDb, workspaceId: string, userId: string, documentId: string, claimId: string, method: PaymentMethod = "upi", amountInput?: string): Promise<ResolveResult & { message?: string }> {
  const [claimed] = await db
    .update(c)
    .set({ status: "recorded", resolvedAt: new Date() })
    .where(and(eq(c.id, claimId), eq(c.workspaceId, workspaceId), eq(c.documentId, documentId), eq(c.status, "pending")))
    .returning();
  if (!claimed) {
    const [exists] = await db.select({ id: c.id }).from(c).where(and(eq(c.id, claimId), eq(c.workspaceId, workspaceId), eq(c.documentId, documentId))).limit(1);
    return exists ? { ok: false, reason: "already_done", message: MESSAGES.already_done } : { ok: false, reason: "not_found", message: MESSAGES.not_found };
  }
  // The owner may correct the amount to what really reached their account. It is parsed by the money engine and must be above zero;
  // recordPayment then refuses anything above the balance.
  let amountMinor = claimed.amountMinor;
  if (amountInput !== undefined && amountInput.trim() !== "") {
    const parsed = parsePaymentAmount(amountInput, claimed.currency);
    if (!parsed.ok) {
      await db.update(c).set({ status: "pending", resolvedAt: null }).where(eq(c.id, claimed.id));
      return { ok: false, reason: "not_recorded", message: parsed.error };
    }
    amountMinor = parsed.minor;
  }
  const differs = amountMinor !== claimed.amountMinor;
  const note = `Client's payment notice${claimed.reference ? `, reference ${claimed.reference}` : ""}${differs ? ` (client said ${formatMoney(claimed.amountMinor, claimed.currency)}; recorded as received)` : ""}`.slice(0, 200);
  const paid = await recordPayment(db, workspaceId, userId, { documentId: claimed.documentId, amountMinor, paidOn: claimed.paidOn, method, note });
  if (!paid.ok) {
    await db.update(c).set({ status: "pending", resolvedAt: null }).where(eq(c.id, claimed.id));
    const why = paid.reason === "too_much" ? `The invoice now owes less than ${formatMoney(amountMinor, claimed.currency)}, so this amount is too much. Enter a smaller amount, or dismiss the notice.` : MESSAGES.not_recorded;
    return { ok: false, reason: "not_recorded", message: why };
  }
  await db.update(c).set({ paymentId: paid.id }).where(eq(c.id, claimed.id));
  return { ok: true };
}

/** The owner says the money did not arrive (or the notice was a mistake). Reminders for the invoice are free to resume. RULE: workspace-scoped. */
export async function dismissClaim(db: AppDb, workspaceId: string, documentId: string, claimId: string): Promise<ResolveResult & { message?: string }> {
  const rows = await db.update(c).set({ status: "dismissed", resolvedAt: new Date() }).where(and(eq(c.id, claimId), eq(c.workspaceId, workspaceId), eq(c.documentId, documentId), eq(c.status, "pending"))).returning({ id: c.id });
  if (rows.length) return { ok: true };
  const [exists] = await db.select({ id: c.id }).from(c).where(and(eq(c.id, claimId), eq(c.workspaceId, workspaceId), eq(c.documentId, documentId))).limit(1);
  return exists ? { ok: false, reason: "already_done", message: MESSAGES.already_done } : { ok: false, reason: "not_found", message: MESSAGES.not_found };
}

