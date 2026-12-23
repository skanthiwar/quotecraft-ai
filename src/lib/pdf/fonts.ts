import path from "node:path";
import { Font } from "@react-pdf/renderer";

/**
 * Fonts are bundled in the repo (src/assets/fonts) because the Vercel runtime
 * has no system fonts and no persistent disk. next.config.ts makes sure these
 * files are included in the deployed function (outputFileTracingIncludes).
 *
 * Two families: "Inter" for all text, and "InterSymbol" ONLY for the currency
 * sign, because the rupee glyph lives in Inter's latin-ext file, which lacks
 * digits and some punctuation.
 */
const dir = path.join(process.cwd(), "src", "assets", "fonts");
const weights = [400, 600, 700] as const;

let registered = false;
export function registerPdfFonts() {
  if (registered) return;
  Font.register({
    family: "Inter",
    fonts: weights.map((w) => ({ src: path.join(dir, `inter-latin-${w}-normal.woff`), fontWeight: w })),
  });
  Font.register({
    family: "InterSymbol",
    fonts: weights.map((w) => ({ src: path.join(dir, `inter-latin-ext-${w}-normal.woff`), fontWeight: w })),
  });
  // Never hyphenate words in a business document.
  Font.registerHyphenationCallback((word) => [word]);
  registered = true;
}
