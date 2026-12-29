/**
 * Bills kept with expenses. The rules live here, in one place: what a bill may be, how big, and how much one workspace may keep.
 * The type is read from the file's first bytes (never from its name or the browser's claim), like the logo.
 */
export const MAX_BILL_BYTES = 1024 * 1024;
/** Everything one workspace may keep in bills. Checked on the server when a bill is saved. */
export const WORKSPACE_BILL_QUOTA_BYTES = 100 * 1024 * 1024;

export type BillMime = "image/png" | "image/jpeg" | "application/pdf";

export const billMimeLabels: Record<BillMime, string> = { "image/png": "PNG image", "image/jpeg": "JPEG image", "application/pdf": "PDF" };

export function sniffBill(bytes: Uint8Array): BillMime | null {
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length > 8 && png.every((b, i) => bytes[i] === b)) return "image/png";
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  // "%PDF-" at the very start. (Some real PDFs have a few junk bytes first; those are refused, which is the safe side.)
  if (bytes.length > 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d) return "application/pdf";
  return null;
}

export type BillCheck = { ok: true; mime: BillMime } | { ok: false; error: string };

export function checkBill(bytes: Uint8Array): BillCheck {
  if (bytes.length === 0) return { ok: false, error: "The file is empty." };
  if (bytes.length > MAX_BILL_BYTES) return { ok: false, error: "A bill must be 1 MB or smaller. Take a smaller photo or use a PDF." };
  const mime = sniffBill(bytes);
  if (!mime) return { ok: false, error: "Use a JPG or PNG photo, or a PDF." };
  return { ok: true, mime };
}

/** A safe name to show and to download as: no folders, no control characters, at most 80 characters. */
export function cleanBillName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const base = raw.split(/[\\/]/).pop() ?? "";
  return base.replace(/[\u0000-\u001f\u007f"<>:*?|]/g, "").trim().slice(0, 80);
}

/** Where a picture of `w`×`h` pixels should be shrunk to so its longest side is `max`. Never makes it bigger. Used by the browser before upload. */
export function fitWithin(w: number, h: number, max: number): { width: number; height: number } {
  if (!(w > 0) || !(h > 0)) return { width: 1, height: 1 };
  const scale = Math.min(1, max / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

export const formatBytes = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
