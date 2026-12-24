import { createHmac, timingSafeEqual } from "node:crypto";

const API = "https://api.razorpay.com/v1";

/** Billing is on only when ALL of these are set. Otherwise the app runs in "beta" mode with no payments. */
export function billingConfig() {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
  const planId = process.env.RAZORPAY_PLAN_ID_PRO?.trim();
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
  if (!keyId || !keySecret || !planId || !webhookSecret) return null;
  return { keyId, keySecret, planId, webhookSecret };
}
export const billingEnabled = () => billingConfig() !== null;

/** What Razorpay tells us about a subscription (only the fields we use). Timestamps are Unix seconds. */
export interface RzpSubscription {
  id: string;
  status: string;
  current_end?: number | null;
  ended_at?: number | null;
  short_url?: string | null;
  notes?: Record<string, string> | unknown[] | null;
}

async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const cfg = billingConfig();
  if (!cfg) throw new Error("Billing is not configured");
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Basic ${Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString("base64")}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Razorpay ${method} ${path.replace(/\/sub_\w+/, "/sub_…")} failed with ${res.status}`);
  return (await res.json()) as T;
}

/** Starts a monthly Pro subscription; the customer pays on Razorpay's own hosted page (`short_url`). */
export function createSubscription(workspaceId: string): Promise<RzpSubscription> {
  const cfg = billingConfig();
  if (!cfg) throw new Error("Billing is not configured");
  return call("POST", "/subscriptions", {
    plan_id: cfg.planId,
    total_count: 120, // ten years of months; the customer can cancel any time
    quantity: 1,
    customer_notify: true,
    notes: { workspace_id: workspaceId },
  });
}

export const fetchSubscription = (id: string) => call<RzpSubscription>("GET", `/subscriptions/${encodeURIComponent(id)}`);

/** Cancels at the end of the period already paid for, so the customer keeps what they paid for. */
export const cancelAtPeriodEnd = (id: string) => call<RzpSubscription>("POST", `/subscriptions/${encodeURIComponent(id)}/cancel`, { cancel_at_cycle_end: true });

/** True only if `signature` is the HMAC-SHA256 (hex) of the exact raw body under the webhook secret. */
export function verifyWebhookSignature(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature.trim());
  return a.length === b.length && timingSafeEqual(a, b);
}
