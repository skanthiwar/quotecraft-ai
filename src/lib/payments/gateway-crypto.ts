import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Encrypts an owner's payment-gateway secrets before they reach the database (AES-256-GCM, a fresh random nonce each time, the
 * authentication tag stored with it, so any change to the stored text is detected). The key comes ONLY from the server's
 * GATEWAY_ENCRYPTION_KEY (at least 32 characters; hashed to a 32-byte key). Without it the whole online-payments feature is off:
 * we never store a secret in the clear as a fallback.
 */
const VERSION = "v1";

function key(raw: string | undefined = process.env.GATEWAY_ENCRYPTION_KEY): Buffer | null {
  const v = raw?.trim();
  return v && v.length >= 32 ? createHash("sha256").update(v).digest() : null;
}

export const gatewayAvailable = (raw?: string) => key(raw) !== null;

export function encryptSecret(plain: string, raw?: string): string {
  const k = key(raw);
  if (!k) throw new Error("GATEWAY_ENCRYPTION_KEY is not set");
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", k, iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [VERSION, iv.toString("base64"), c.getAuthTag().toString("base64"), enc.toString("base64")].join(".");
}

/** The original text, or null if the value was changed, is malformed, or the key is wrong or missing. */
export function decryptSecret(stored: string, raw?: string): string | null {
  const k = key(raw);
  if (!k) return null;
  const [v, iv, tag, data] = stored.split(".");
  if (v !== VERSION || !iv || !tag || !data) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", k, Buffer.from(iv, "base64"));
    d.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
