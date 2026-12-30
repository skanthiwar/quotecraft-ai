import type { MetadataRoute } from "next";
import { resolveAppUrls } from "@/lib/auth/urls";

/** The pages anyone may find through a search engine. Private links (shared documents, portals, invitations) are never listed. */
const PUBLIC_PATHS = ["/", "/sign-up", "/sign-in", "/terms", "/privacy", "/contact"] as const;

export default function sitemap(): MetadataRoute.Sitemap {
  const { baseURL } = resolveAppUrls(process.env);
  return PUBLIC_PATHS.map((p) => ({ url: `${baseURL}${p === "/" ? "" : p}` }));
}
