/**
 * The business's own accent colour for everything its CLIENTS see: the PDFs, the shared pages and the emails sent to clients.
 * QuoteCraft's own screens and emails (sign-in, invitations, trial notices) never change. Plain module (no "use client"), so
 * server and browser code can both use it.
 */

/** What every business gets until it picks its own: the QuoteCraft charcoal. */
export const DEFAULT_ACCENT = "#1D2124";

/** Contrast needed against white. White text sits on the accent (buttons), and accent text sits on the paper colour (F5F1EA, a touch darker than white), so this keeps both at 4.5:1 or better. */
export const MIN_CONTRAST_ON_WHITE = 5.2;

export interface AccentPreset {
  id: string;
  name: string;
  hex: string;
}

/** The curated choices shown in Settings. Every one of them passes the contrast rule (a test checks). */
export const ACCENT_PRESETS: readonly AccentPreset[] = [
  { id: "charcoal", name: "Charcoal", hex: "#1D2124" },
  { id: "emerald", name: "Emerald", hex: "#00573D" },
  { id: "teal", name: "Deep teal", hex: "#0F5C63" },
  { id: "ink-blue", name: "Ink blue", hex: "#1F3A5F" },
  { id: "oxblood", name: "Oxblood", hex: "#7A1F2B" },
  { id: "terracotta", name: "Terracotta", hex: "#8F4A28" },
];

const HEX = /^#[0-9A-Fa-f]{6}$/;
export const isHexColor = (v: string) => HEX.test(v);

const channel = (c: number) => {
  const v = c / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const rgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};

/** WCAG contrast ratio of a colour on white, 1 to 21. */
export function contrastOnWhite(hex: string): number {
  return 1.05 / (luminance(hex) + 0.05);
}

/** Why a colour cannot be used, in plain words, or null when it is fine. */
export function accentProblem(hex: string): string | null {
  if (!isHexColor(hex)) return "Enter a colour like #1D2124 (a # and six letters or numbers).";
  if (contrastOnWhite(hex) < MIN_CONTRAST_ON_WHITE) return "That colour is too light to read on a document. Pick a darker one.";
  return null;
}

/** A stored value, made safe: anything that is not a usable colour falls back to the default, so a bad value can never reach a document. */
export function accentOrDefault(value: string | null | undefined): string {
  return value && accentProblem(value) === null ? value.toUpperCase() : DEFAULT_ACCENT;
}

/** The colour darkened by a share (0 to 1), for hover states. */
export function darken(hex: string, amount = 0.2): string {
  const [r, g, b] = rgb(hex).map((c) => Math.round(c * (1 - amount)));
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

/**
 * CSS variables that re-colour a page for one business: put them in the `style` of the page's outer element. Only the
 * primary colour, its hover and the link colours change; everything else (text, paper, borders, status colours) stays.
 * Returns undefined for the default so the page is exactly as before.
 */
export function accentStyle(value: string | null | undefined): Record<string, string> | undefined {
  const hex = accentOrDefault(value);
  if (hex === DEFAULT_ACCENT) return undefined;
  const hover = darken(hex);
  return { "--color-indigo": hex, "--color-indigo-hover": hover, "--color-link": hex, "--color-link-hover": hover };
}
