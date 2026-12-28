/**
 * Who runs the site, shown on the privacy policy, terms, contact page and footer. The support address is a public setting
 * (NEXT_PUBLIC_SUPPORT_EMAIL), not hard-coded, so it can be changed without editing the pages; when it is not set the pages say
 * so honestly instead of showing a made-up address.
 */
export const SITE = {
  product: "QuoteCraft AI",
  operator: "Swapnil Kanthiwar",
  /** The date the privacy policy and terms were last changed. Update it whenever their wording changes. */
  legalUpdated: "28 December 2026",
  supportEmail: (process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? "").trim(),
} as const;
