import type { MetadataRoute } from "next";
import { resolveAppUrls } from "@/lib/auth/urls";

/** What search engines may read: the public pages only. The app, the API and every private client link stay out of search. */
export default function robots(): MetadataRoute.Robots {
  const { baseURL } = resolveAppUrls(process.env);
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/api/", "/dashboard", "/proposals", "/quotations", "/invoices", "/credit-notes", "/reports", "/clients", "/expenses", "/templates", "/search", "/settings", "/share/", "/portal/", "/join/", "/offline"],
      },
    ],
    sitemap: `${baseURL}/sitemap.xml`,
  };
}
