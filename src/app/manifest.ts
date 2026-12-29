import type { MetadataRoute } from "next";
import { PWA_BACKGROUND, PWA_ICONS, PWA_THEME } from "@/lib/pwa";

/** The web app manifest: what the phone shows when QuoteCraft is added to the home screen. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/dashboard",
    name: "QuoteCraft AI",
    short_name: "QuoteCraft",
    description: "Proposals, GST-ready quotations and invoices for Indian freelancers and small agencies.",
    // Signed out, the normal sign-in redirect happens.
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: PWA_BACKGROUND,
    theme_color: PWA_THEME,
    icons: PWA_ICONS.flatMap((i) =>
      i.kind === "apple" ? [] : [{ src: `/pwa-icons/${i.name}`, sizes: `${i.size}x${i.size}`, type: "image/png", purpose: i.kind }],
    ),
    shortcuts: [
      { name: "New quotation", short_name: "Quotation", url: "/quotations/new" },
      { name: "New invoice", short_name: "Invoice", url: "/invoices/new" },
      { name: "Clients", url: "/clients" },
    ],
  };
}
