import { MAX_LOGO_BYTES } from "./logo";
import { LOGO_MAX_INPUT_BYTES, LOGO_QUALITY_STEPS, LOGO_SHRINK_STEPS, canSendAsIs, fitWithin } from "./logo-fit";

export type PreparedLogo = { ok: true; file: File; changed: boolean } | { ok: false; error: string };

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

/**
 * Browser only. Makes a picked image fit the logo rules so people are not turned away for a big file: reads PNG, JPEG, WebP or GIF,
 * shrinks it to the size documents need, and saves it as PNG (keeping a transparent background) or, when that is still too big, JPEG on
 * white. The server checks everything again, so this is only a convenience. Returns the original file when it already fits.
 */
export async function prepareLogo(file: File): Promise<PreparedLogo> {
  if (file.size > LOGO_MAX_INPUT_BYTES) return { ok: false, error: "That file is over 10 MB. Choose a smaller image." };
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return { ok: false, error: "We could not read that image. Use a PNG or JPG." };
  }
  try {
    if (canSendAsIs(file, bitmap.width, bitmap.height)) return { ok: true, file, changed: false };
    const keepTransparency = file.type !== "image/jpeg";
    for (const shrink of LOGO_SHRINK_STEPS) {
      const base = fitWithin(bitmap.width, bitmap.height);
      const width = Math.max(1, Math.round(base.width * shrink));
      const height = Math.max(1, Math.round(base.height * shrink));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return { ok: false, error: "We could not read that image. Use a PNG or JPG." };
      if (keepTransparency) {
        ctx.drawImage(bitmap, 0, 0, width, height);
        const png = await toBlob(canvas, "image/png");
        if (png && png.size <= MAX_LOGO_BYTES) return { ok: true, file: new File([png], "logo.png", { type: "image/png" }), changed: true };
      }
      // JPEG has no transparency: put the picture on white.
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.globalCompositeOperation = "source-over";
      for (const q of LOGO_QUALITY_STEPS) {
        const jpg = await toBlob(canvas, "image/jpeg", q);
        if (jpg && jpg.size <= MAX_LOGO_BYTES) return { ok: true, file: new File([jpg], "logo.jpg", { type: "image/jpeg" }), changed: true };
      }
    }
    return { ok: false, error: "We could not make that image small enough. Try a simpler or smaller logo." };
  } finally {
    bitmap.close?.();
  }
}
