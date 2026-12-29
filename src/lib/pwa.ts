/**
 * Shared facts about the installable app: the brand colours (the same values as in globals.css, repeated here because
 * a manifest and a generated image cannot read CSS variables) and the list of app icons.
 */
export const PWA_THEME = "#1d2124"; // --color-indigo
export const PWA_BACKGROUND = "#f5f1ea"; // --color-canvas
export const PWA_GRADIENT = ["#1d2124", "#3a4046"] as const; // the "bg-ai" gradient used by the logo tile

export interface PwaIcon {
  /** The file name served from /pwa-icons/. */
  name: string;
  size: number;
  /** "any": a rounded tile. "maskable": full-bleed so Android can crop it to any shape. "apple": full-bleed, iOS rounds it. */
  kind: "any" | "maskable" | "apple";
}

export const PWA_ICONS: PwaIcon[] = [
  { name: "icon-192.png", size: 192, kind: "any" },
  { name: "icon-512.png", size: 512, kind: "any" },
  { name: "maskable-512.png", size: 512, kind: "maskable" },
  { name: "apple-180.png", size: 180, kind: "apple" },
];

export const OFFLINE_PATH = "/offline";
