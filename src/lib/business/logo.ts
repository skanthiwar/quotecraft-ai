export const MAX_LOGO_BYTES = 256 * 1024;

export type LogoFormat = { mime: "image/png" | "image/jpeg"; pdfFormat: "png" | "jpg" };

/**
 * Identifies the image from its first bytes ("magic numbers"), never from the
 * file name or the browser-supplied type, which can both be faked.
 * Only PNG and JPEG are accepted: the PDF library cannot draw SVG/WebP, and
 * SVG files can carry scripts.
 */
export function sniffLogo(bytes: Uint8Array): LogoFormat | null {
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length > 8 && png.every((b, i) => bytes[i] === b)) return { mime: "image/png", pdfFormat: "png" };
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: "image/jpeg", pdfFormat: "jpg" };
  }
  return null;
}

export type LogoCheck = { ok: true; format: LogoFormat } | { ok: false; error: string };

export function checkLogo(bytes: Uint8Array): LogoCheck {
  if (bytes.length === 0) return { ok: false, error: "The file is empty." };
  if (bytes.length > MAX_LOGO_BYTES) return { ok: false, error: "The logo must be 256 KB or smaller." };
  const format = sniffLogo(bytes);
  if (!format) return { ok: false, error: "Use a PNG or JPG image." };
  return { ok: true, format };
}
