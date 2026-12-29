import { randomBytes } from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import type { PaymentMethod } from "@/db/schema/payments";
import { recordAudit } from "@/lib/audit";
import { todayIst } from "@/lib/dates";
import { logEvent } from "@/lib/log";
import { formatMoney } from "@/lib/money";
import { unpaidInvoices } from "@/lib/reports/overdue";
import { verifyWebhookSignature } from "@/lib/billing/razorpay";
import { TOKEN_FORMAT } from "@/lib/share/repo";
import { decryptSecret, encryptSecret, gatewayAvailable } from "./gateway-crypto";
import { createPaymentLink, GatewayError, KEY_ID_PATTERN, modeOfKeyId, verifyKeys } from "./gateway-razorpay";
import { emailConfigured } from "@/lib/email/send-document";
import { recordPayment } from "./repo";

const { paymentGateways: g, gatewayPayments: gp, shareLinks: s, documents: d } = schema;

/** A started payment page is reused for this long if the balance has not changed, so repeated clicks do not pile up links. */
const REUSE_HOURS = 24;
/** How long a payment page stays open at Razorpay. */
const LINK_LIFETIME_DAYS = 3;

export interface GatewayStatus {
  /** The server has an encryption key, so secrets can be stored safely. Without it the feature is off. */
  available: boolean;
  connected: boolean;
  enabled: boolean;
  /** Receipts are emailed to the client automatically when an online payment is recorded. */
  autoReceipt: boolean;
  mode: "test" | "live" | null;
  /** Only the first and last few characters, never the whole id and never the secret. */
  keyHint: string | null;
  hookToken: string | null;
}

const hint = (keyId: string) => `${keyId.slice(0, 9)}…${keyId.slice(-4)}`;

export async function getGatewayStatus(db: AppDb, workspaceId: string): Promise<GatewayStatus> {
  const available = gatewayAvailable();
  const [row] = await db.select({ keyId: g.keyId, mode: g.mode, enabled: g.enabled, autoReceipt: g.autoReceipt, hookToken: g.hookToken }).from(g).where(eq(g.workspaceId, workspaceId)).limit(1);
  if (!row) return { available, connected: false, enabled: false, autoReceipt: false, mode: null, keyHint: null, hookToken: null };
  return { available, connected: true, enabled: row.enabled, autoReceipt: row.autoReceipt, mode: row.mode, keyHint: hint(row.keyId), hookToken: row.hookToken };
}

export type ConnectResult =
  | { ok: true; mode: "test" | "live"; hookToken: string; /** Shown to the owner ONCE so they can paste it into Razorpay. */ webhookSecret: string }
  | { ok: false; reason: "unavailable" | "bad_format" | "bad_keys" | "razorpay"; message: string };

/**
 * Saves the owner's Razorpay keys after proving they work. We make up the webhook secret (the owner pastes it into Razorpay), and it
 * is returned this one time only. Connecting again replaces the keys and issues a new secret and address. RULE: workspace-scoped.
 */
export async function connectGateway(db: AppDb, workspaceId: string, userId: string, input: { keyId: string; keySecret: string }): Promise<ConnectResult> {
  if (!gatewayAvailable()) return { ok: false, reason: "unavailable", message: "Online payments are not switched on for this site yet." };
  const keyId = input.keyId.trim();
  const keySecret = input.keySecret.trim();
  if (!KEY_ID_PATTERN.test(keyId)) return { ok: false, reason: "bad_format", message: "The Key ID should look like rzp_test_… or rzp_live_…. Copy it from Razorpay > Settings > API Keys." };
  if (keySecret.length < 10 || keySecret.length > 80 || /\s/.test(keySecret)) return { ok: false, reason: "bad_format", message: "That Key Secret does not look right. Copy it again from Razorpay." };
  try {
    await verifyKeys({ keyId, keySecret });
  } catch (e) {
    if (e instanceof GatewayError) return { ok: false, reason: e.kind === "bad_keys" ? "bad_keys" : "razorpay", message: e.kind === "bad_keys" ? "Razorpay did not accept these keys. Check them and try again." : e.message };
    throw e;
  }
  const webhookSecret = randomBytes(24).toString("base64url");
  const hookToken = randomBytes(24).toString("base64url");
  const mode = modeOfKeyId(keyId);
  const values = { userId, keyId, keySecretEnc: encryptSecret(keySecret), webhookSecretEnc: encryptSecret(webhookSecret), hookToken, mode, enabled: true, updatedAt: new Date() };
  await db.insert(g).values({ workspaceId, ...values }).onConflictDoUpdate({ target: g.workspaceId, set: values });
  return { ok: true, mode, hookToken, webhookSecret };
}

export async function setGatewayEnabled(db: AppDb, workspaceId: string, enabled: boolean): Promise<boolean> {
  const rows = await db.update(g).set({ enabled, updatedAt: new Date() }).where(eq(g.workspaceId, workspaceId)).returning({ id: g.workspaceId });
  return rows.length > 0;
}

export async function setGatewayAutoReceipt(db: AppDb, workspaceId: string, on: boolean): Promise<boolean> {
  const rows = await db.update(g).set({ autoReceipt: on, updatedAt: new Date() }).where(eq(g.workspaceId, workspaceId)).returning({ id: g.workspaceId });
  return rows.length > 0;
}

/** Forgets the keys. Payments already recorded stay; a started payment page can no longer be recorded automatically. */
export async function disconnectGateway(db: AppDb, workspaceId: string): Promise<boolean> {
  const rows = await db.delete(g).where(eq(g.workspaceId, workspaceId)).returning({ id: g.workspaceId });
  return rows.length > 0;
}

export async function gatewayAcceptsPayments(db: AppDb, workspaceId: string): Promise<boolean> {
  if (!gatewayAvailable()) return false;
  const [row] = await db.select({ enabled: g.enabled }).from(g).where(eq(g.workspaceId, workspaceId)).limit(1);
  return !!row?.enabled;
}

export type PayNowFailure = "not_found" | "not_invoice" | "not_open" | "paid" | "unavailable" | "currency" | "failed";
export type PayNowResult = { ok: true; url: string; reused: boolean } | { ok: false; reason: PayNowFailure; message?: string };

const FAILURE_TEXT: Record<PayNowFailure, string> = {
  not_found: "This link is no longer available.",
  not_invoice: "Online payment is only for invoices.",
  not_open: "This invoice is not open for payment. Please contact the sender.",
  paid: "Nothing is owed on this invoice any more. Thank you.",
  unavailable: "Online payment is not available for this invoice. Please use another way to pay or contact the sender.",
  currency: "Online payment is only available for invoices in rupees.",
  failed: "We could not start the payment. Please try again, or use another way to pay.",
};
export const payNowText = (r: PayNowFailure) => FAILURE_TEXT[r];

/**
 * A client presses "Pay now" on an invoice's private link. The AMOUNT is worked out here from saved records (total less payments and
 * credit notes), never taken from the browser. A Razorpay payment link for exactly that balance is made with the OWNER's keys, and the
 * client is sent to Razorpay's own page: card or bank details never touch QuoteCraft. Nothing is marked paid here; that happens only
 * when Razorpay's signed message arrives (see handleGatewayWebhook). RULE: everything but the token comes from the database.
 */
export async function startPayNow(db: AppDb, token: string, origin: string, now = new Date()): Promise<PayNowResult> {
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
  if (doc.status === "paid") return { ok: false, reason: "paid" };
  if (doc.status !== "sent") return { ok: false, reason: "not_open" };
  if (doc.currency !== "INR") return { ok: false, reason: "currency" };

  const [gw] = await db.select().from(g).where(eq(g.workspaceId, link.workspaceId)).limit(1);
  if (!gatewayAvailable() || !gw || !gw.enabled) return { ok: false, reason: "unavailable" };
  const keySecret = decryptSecret(gw.keySecretEnc);
  if (!keySecret) return { ok: false, reason: "unavailable" };

  const owed = (await unpaidInvoices(db, link.workspaceId, todayIst(now))).currencies.flatMap((b) => b.rows).find((x) => x.id === doc.id);
  if (!owed || owed.balanceMinor <= 0n) return { ok: false, reason: "paid" };
  const amountMinor = owed.balanceMinor;

  // The same balance, asked again soon: give back the page we already made.
  const since = new Date(now.getTime() - REUSE_HOURS * 3_600_000);
  const open = await db
    .select({ shortUrl: gp.shortUrl, amountMinor: gp.amountMinor, createdAt: gp.createdAt })
    .from(gp)
    .where(and(eq(gp.workspaceId, link.workspaceId), eq(gp.documentId, doc.id), eq(gp.status, "created")))
    .orderBy(desc(gp.createdAt))
    .limit(1);
  if (open[0] && open[0].amountMinor === amountMinor && open[0].createdAt >= since) return { ok: true, url: open[0].shortUrl, reused: true };

  const [profile] = await db.select({ name: schema.businessProfiles.businessName }).from(schema.businessProfiles).where(eq(schema.businessProfiles.workspaceId, link.workspaceId)).limit(1);
  const referenceId = `qc_${randomBytes(15).toString("hex")}`;
  try {
    const made = await createPaymentLink(
      { keyId: gw.keyId, keySecret },
      {
        amountMinor,
        referenceId,
        description: `${doc.number ? `Invoice ${doc.number}` : "Invoice"}${profile?.name ? ` from ${profile.name}` : ""}`.slice(0, 200),
        customerName: doc.clientName.slice(0, 100),
        callbackUrl: `${origin}/share/${token}`,
        expireBy: Math.floor(now.getTime() / 1000) + LINK_LIFETIME_DAYS * 86_400,
      },
    );
    if (!made.id || !/^https:\/\//.test(made.short_url ?? "")) return { ok: false, reason: "failed" };
    await db.insert(gp).values({ workspaceId: link.workspaceId, documentId: doc.id, linkId: made.id, referenceId, shortUrl: made.short_url, amountMinor, currency: "INR" });
    return { ok: true, url: made.short_url, reused: false };
  } catch (e) {
    logEvent("warn", "gateway.link_failed", { kind: e instanceof GatewayError ? e.kind : "error" });
    return { ok: false, reason: "failed", message: e instanceof GatewayError && e.kind === "unavailable" ? e.message : undefined };
  }
}

const METHOD: Record<string, PaymentMethod> = { upi: "upi", card: "card", netbanking: "bank_transfer", emi: "card", wallet: "other" };

interface RzpWebhook {
  event?: string;
  payload?: {
    payment_link?: { entity?: { id?: string; reference_id?: string; amount_paid?: number; amount?: number; status?: string } };
    payment?: { entity?: { id?: string; method?: string } };
  };
}

export type WebhookOutcome = "recorded" | "needs_review" | "duplicate" | "ignored" | "cancelled" | "expired";
export type WebhookResult = { ok: true; outcome: WebhookOutcome } | { ok: false; status: 400 | 401 | 404 | 500 };

/**
 * Razorpay's message to ONE owner's webhook address. Believed only if (1) the address token is one we issued, (2) the signature over the
 * EXACT raw body matches that owner's secret, (3) the payment link in it is one WE made for that same workspace, and (4) the amount paid
 * equals the amount we asked for. Each link is recorded once (an atomic status change), so retries and replays do nothing. If money
 * arrived but cannot be recorded safely (invoice settled meanwhile), it is flagged for the owner instead of being guessed at.
 * Works even when the owner has switched "Pay now" off since: a payment already made must still be recorded.
 */
export async function handleGatewayWebhook(db: AppDb, hookToken: string, rawBody: string, signature: string | null, today = todayIst()): Promise<WebhookResult> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(hookToken)) return { ok: false, status: 404 };
  const [gw] = await db.select({ workspaceId: g.workspaceId, userId: g.userId, webhookSecretEnc: g.webhookSecretEnc, autoReceipt: g.autoReceipt }).from(g).where(eq(g.hookToken, hookToken)).limit(1);
  if (!gw) return { ok: false, status: 404 };
  const secret = decryptSecret(gw.webhookSecretEnc);
  if (!secret || !verifyWebhookSignature(rawBody, signature, secret)) return { ok: false, status: 401 };
  let body: RzpWebhook;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return { ok: false, status: 400 };
  }
  const event = body.event ?? "";
  const entity = body.payload?.payment_link?.entity;
  if (!entity?.id) return { ok: true, outcome: "ignored" };

  const [row] = await db.select().from(gp).where(and(eq(gp.workspaceId, gw.workspaceId), eq(gp.linkId, entity.id))).limit(1);
  if (!row) return { ok: true, outcome: "ignored" }; // not a link we made for this owner

  if (event === "payment_link.cancelled" || event === "payment_link.expired") {
    const status = event === "payment_link.cancelled" ? "cancelled" : "expired";
    await db.update(gp).set({ status }).where(and(eq(gp.id, row.id), eq(gp.status, "created")));
    return { ok: true, outcome: status };
  }
  if (event !== "payment_link.paid") return { ok: true, outcome: "ignored" };

  const paymentId = body.payload?.payment?.entity?.id ?? null;
  const paidMinor = typeof entity.amount_paid === "number" && Number.isInteger(entity.amount_paid) ? BigInt(entity.amount_paid) : null;

  // Claim it once. Anything already paid or flagged is a retry.
  const [claimed] = await db.update(gp).set({ status: "paid", razorpayPaymentId: paymentId, paidAt: new Date() }).where(and(eq(gp.id, row.id), inArray(gp.status, ["created", "cancelled", "expired"]))).returning({ id: gp.id });
  if (!claimed) return { ok: true, outcome: "duplicate" };

  const flag = async (note: string) => {
    await db.update(gp).set({ status: "needs_review", note }).where(eq(gp.id, row.id));
    await recordAudit(db, { workspaceId: gw.workspaceId, userId: null, action: "gateway.payment_recorded", targetId: row.documentId, summary: "An online payment needs your review", ip: null });
    logEvent("warn", "gateway.needs_review", { reason: note.slice(0, 80) });
    return { ok: true, outcome: "needs_review" } as const;
  };
  if (paidMinor === null || paidMinor !== row.amountMinor) {
    return flag("Razorpay reports a different amount from the one we asked for. Check your Razorpay dashboard before recording anything.");
  }
  try {
    const methodRaw = body.payload?.payment?.entity?.method ?? "";
    const rec = await recordPayment(db, gw.workspaceId, gw.userId, {
      documentId: row.documentId,
      amountMinor: row.amountMinor,
      paidOn: today,
      method: METHOD[methodRaw] ?? "other",
      note: `Online payment via Razorpay${paymentId ? ` (${paymentId})` : ""}`,
    });
    if (!rec.ok) {
      const why = rec.reason === "too_much" ? "this invoice was already settled or reduced before the online payment arrived" : "this invoice can no longer take a payment";
      return flag(`Razorpay says ${formatMoney(row.amountMinor, row.currency)} was paid, but ${why}. Check your Razorpay dashboard, then refund it or record it by hand.`);
    }
    await db.update(gp).set({ recordedPaymentId: rec.id }).where(eq(gp.id, row.id));
    if (gw.autoReceipt) {
      // Best effort and AFTER the payment is safely recorded: a receipt problem must never undo or hide the payment.
      try {
        const note = await sendAutoReceipt(db, gw.workspaceId, row.documentId, rec.id);
        await db.update(gp).set({ note }).where(eq(gp.id, row.id));
      } catch (e) {
        logEvent("warn", "gateway.receipt_failed", { message: e instanceof Error ? e.message.slice(0, 200) : "unknown" });
      }
    }
    await recordAudit(db, { workspaceId: gw.workspaceId, userId: null, action: "gateway.payment_recorded", targetId: row.documentId, summary: `Online payment of ${formatMoney(row.amountMinor, row.currency)} recorded`, ip: null });
    return { ok: true, outcome: "recorded" };
  } catch (e) {
    // Could not record: release the claim so Razorpay's retry can try again.
    await db.update(gp).set({ status: "created", razorpayPaymentId: null, paidAt: null }).where(eq(gp.id, row.id));
    logEvent("error", "gateway.record_failed", { message: e instanceof Error ? e.message.slice(0, 200) : "unknown" });
    return { ok: false, status: 500 };
  }
}

/**
 * The owner says they dealt with a flagged online payment (refunded it in Razorpay, or recorded it by hand). Only a "needs review" one can
 * be resolved, and only once. It never records money by itself. RULE: workspace-scoped.
 */
export async function resolveGatewayPayment(db: AppDb, workspaceId: string, documentId: string, id: string): Promise<"ok" | "not_found" | "not_flagged"> {
  const done = await db
    .update(gp)
    .set({ status: "resolved", note: "Dealt with by you." })
    .where(and(eq(gp.id, id), eq(gp.workspaceId, workspaceId), eq(gp.documentId, documentId), eq(gp.status, "needs_review")))
    .returning({ id: gp.id });
  if (done.length) return "ok";
  const [exists] = await db.select({ id: gp.id }).from(gp).where(and(eq(gp.id, id), eq(gp.workspaceId, workspaceId), eq(gp.documentId, documentId))).limit(1);
  return exists ? "not_flagged" : "not_found";
}

/**
 * Emails the client a receipt for an online payment that was just recorded, to the SAVED email of the invoice's client only (never an
 * address from anywhere else), replies going to the business email (or the owner's sign-in address). Returns a plain-words note for the
 * owner. Counts toward the shared daily email limit like any other email.
 */
async function sendAutoReceipt(db: AppDb, workspaceId: string, documentId: string, paymentId: string): Promise<string> {
  if (!emailConfigured()) return "Receipt email not sent: email is not set up on this site.";
  const [doc] = await db.select({ clientId: d.clientId }).from(d).where(and(eq(d.id, documentId), eq(d.workspaceId, workspaceId))).limit(1);
  const [client] = doc?.clientId ? await db.select({ email: schema.clients.email }).from(schema.clients).where(and(eq(schema.clients.id, doc.clientId), eq(schema.clients.workspaceId, workspaceId))).limit(1) : [];
  const to = client?.email?.trim();
  if (!to) return "Receipt email not sent: this invoice's client has no saved email address. You can send it from the payment below.";
  const [profile] = await db.select({ email: schema.businessProfiles.email }).from(schema.businessProfiles).where(eq(schema.businessProfiles.workspaceId, workspaceId)).limit(1);
  const [owner] = await db.select({ email: schema.user.email }).from(schema.workspaces).innerJoin(schema.user, eq(schema.user.id, schema.workspaces.ownerUserId)).where(eq(schema.workspaces.id, workspaceId)).limit(1);
  const replyTo = profile?.email?.trim() || owner?.email;
  if (!replyTo) return "Receipt email not sent: no reply address is set.";
  // Loaded on demand: the receipt code reaches the public-page code, which imports this file.
  const { emailReceipt } = await import("@/lib/email/receipt-service");
  const r = await emailReceipt(db, workspaceId, documentId, paymentId, { to, replyTo, message: "" });
  return r.ok ? `Receipt emailed to ${to}.` : `Receipt email did not go out: ${r.message}`;
}

export type GatewayPaymentRow = typeof gp.$inferSelect;

/** Online payment attempts on one invoice, newest first, for the owner. RULE: workspace-scoped. */
export async function listGatewayPayments(db: AppDb, workspaceId: string, documentId: string, limit = 10): Promise<GatewayPaymentRow[]> {
  return db.select().from(gp).where(and(eq(gp.workspaceId, workspaceId), eq(gp.documentId, documentId))).orderBy(desc(gp.createdAt)).limit(limit);
}
