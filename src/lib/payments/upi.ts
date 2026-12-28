import QRCode from "qrcode";

/** A UPI address ("name@bank"): letters, digits, dot, dash and underscore before the @, letters after it. */
export const UPI_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,63}@[a-zA-Z][a-zA-Z0-9]{1,31}$/;
export const isValidUpiId = (v: string) => UPI_ID_PATTERN.test(v);

/** Paise as the plain "1234.56" UPI wants. Integer arithmetic only: no floating point touches money. */
export function upiAmount(minor: bigint): string {
  if (minor <= 0n) throw new Error("UPI amount must be positive");
  const rupees = minor / 100n;
  const paise = minor % 100n;
  return `${rupees}.${paise.toString().padStart(2, "0")}`;
}

/**
 * The standard `upi://pay` link. The amount is the invoice's balance, passed in by the server from saved records.
 * The payer's app may still let them change it, and QuoteCraft cannot see the payment: the owner records it themselves.
 */
export function upiPayLink(i: { upiId: string; payeeName: string; amountMinor: bigint; note: string }): string {
  if (!isValidUpiId(i.upiId)) throw new Error("Invalid UPI ID");
  const clean = (s: string, max: number) => s.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
  const q = new URLSearchParams({ pa: i.upiId, pn: clean(i.payeeName, 60) || "Payee", am: upiAmount(i.amountMinor), cu: "INR", tn: clean(i.note, 60) });
  // URLSearchParams writes spaces as "+", but UPI apps expect %20.
  return `upi://pay?${q.toString().replace(/\+/g, "%20")}`;
}

/** The same QR as a PNG (for a PDF, which cannot draw an SVG data address). Built on our server. */
export function upiQrPng(link: string): Promise<Buffer> {
  return QRCode.toBuffer(link, { type: "png", margin: 1, width: 320, errorCorrectionLevel: "M" });
}

/** The link as a QR image (an SVG data URI that can go straight into an <img>). Built on our server, nothing is sent out. */
export async function upiQrDataUri(link: string): Promise<string> {
  const svg = await QRCode.toString(link, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
