/**
 * Talks to the OWNER's Razorpay account with the owner's own keys. Only the fixed Razorpay API host is ever called. Errors say what
 * went wrong in general terms and never contain the keys or Razorpay's raw answer.
 */
const API = "https://api.razorpay.com/v1";

export interface OwnerKeys {
  keyId: string;
  keySecret: string;
}

/** Razorpay key ids look like rzp_test_XXXX or rzp_live_XXXX. */
export const KEY_ID_PATTERN = /^rzp_(test|live)_[A-Za-z0-9]{8,32}$/;
export const modeOfKeyId = (keyId: string): "test" | "live" => (keyId.startsWith("rzp_live_") ? "live" : "test");

export class GatewayError extends Error {
  constructor(
    public readonly kind: "bad_keys" | "rejected" | "unavailable",
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(keys: OwnerKeys, method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      headers: { Authorization: `Basic ${Buffer.from(`${keys.keyId}:${keys.keySecret}`).toString("base64")}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
  } catch {
    throw new GatewayError("unavailable", "We could not reach Razorpay. Please try again in a moment.");
  }
  if (res.status === 401 || res.status === 403) throw new GatewayError("bad_keys", "Razorpay did not accept these keys.");
  if (!res.ok) throw new GatewayError(res.status >= 500 ? "unavailable" : "rejected", res.status >= 500 ? "Razorpay is not responding right now. Please try again in a moment." : "Razorpay refused the request.");
  return (await res.json()) as T;
}

/** A harmless read that only succeeds with working keys. */
export async function verifyKeys(keys: OwnerKeys): Promise<void> {
  await call(keys, "GET", "/payment_links?count=1");
}

export interface PaymentLink {
  id: string;
  short_url: string;
  status: string;
}

export function createPaymentLink(
  keys: OwnerKeys,
  i: { amountMinor: bigint; referenceId: string; description: string; customerName: string; callbackUrl: string; expireBy: number },
): Promise<PaymentLink> {
  return call<PaymentLink>(keys, "POST", "/payment_links", {
    amount: Number(i.amountMinor),
    currency: "INR",
    accept_partial: false,
    reference_id: i.referenceId,
    description: i.description,
    customer: i.customerName ? { name: i.customerName } : undefined,
    notify: { sms: false, email: false },
    reminder_enable: false,
    expire_by: i.expireBy,
    callback_url: i.callbackUrl,
    callback_method: "get",
    notes: { quotecraft_reference: i.referenceId },
  });
}
