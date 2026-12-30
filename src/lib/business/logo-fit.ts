import { MAX_LOGO_BYTES } from "./logo";

/** The biggest a logo needs to be: documents show it at about 150 x 42 points, so 600 x 240 pixels stays sharp on any screen or print. */
export const LOGO_MAX_WIDTH = 600;
export const LOGO_MAX_HEIGHT = 240;
/** Anything above this is refused before we even try to read it. */
export const LOGO_MAX_INPUT_BYTES = 10 * 1024 * 1024;

/** The size an image shrinks to so it fits inside the box, keeping its shape. Never makes an image bigger. */
export function fitWithin(width: number, height: number, maxWidth = LOGO_MAX_WIDTH, maxHeight = LOGO_MAX_HEIGHT): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) return { width: 1, height: 1 };
  const scale = Math.min(1, maxWidth / width, maxHeight / height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** The steps tried, in order, when a re-drawn logo is still over the size limit: JPEG quality, then a smaller picture. */
export const LOGO_QUALITY_STEPS = [0.92, 0.82, 0.7, 0.55] as const;
export const LOGO_SHRINK_STEPS = [1, 0.8, 0.64, 0.5] as const;

/** Whether the file can go to the server as it is: already a PNG or JPEG, small enough, and within the box. */
export function canSendAsIs(file: { type: string; size: number }, width: number, height: number): boolean {
  const fit = fitWithin(width, height);
  return ["image/png", "image/jpeg"].includes(file.type) && file.size <= MAX_LOGO_BYTES && fit.width === width && fit.height === height;
}
