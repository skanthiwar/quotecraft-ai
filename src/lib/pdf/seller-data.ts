import { getDb } from "@/db";
import { sniffLogo } from "@/lib/business/logo";
import { getBusinessProfile, getLogo, getSignature, type BusinessProfile } from "@/lib/business/profile";
import { accentOrDefault } from "@/lib/brand/accent";
import type { SellerInfo } from "./seller";

/** Turns a stored profile into the printable lines under the business name. */
export function sellerDetails(p: Pick<BusinessProfile, "address" | "city" | "state" | "pincode" | "gstin" | "email" | "phone" | "website">): string[] {
  const place = [[p.city, p.state].filter(Boolean).join(", "), p.pincode].filter(Boolean).join(" ");
  const contact = [p.email, p.phone, p.website].filter(Boolean).join("  ·  ");
  return [p.address, place, p.gstin ? `GSTIN: ${p.gstin}` : null, contact || null].filter((x): x is string => !!x);
}

/**
 * Loads the seller block for a workspace from the DATABASE. The browser never
 * supplies these details, so they cannot be spoofed. If no profile exists yet,
 * falls back to the business name typed in the form.
 */
export async function loadSeller(workspaceId: string, fallbackName: string | undefined): Promise<SellerInfo | null> {
  const db = getDb();
  const profile = await getBusinessProfile(db, workspaceId);
  const name = profile.businessName || fallbackName?.trim() || "";
  if (!name) return null;

  let logo: SellerInfo["logo"];
  if (profile.hasLogo) {
    const stored = await getLogo(db, workspaceId);
    const format = stored ? sniffLogo(stored.bytes) : null; // re-check: never feed unknown bytes to the renderer
    if (stored && format) logo = { data: stored.bytes, format: format.pdfFormat };
  }
  let signature: SellerInfo["signature"];
  if (profile.hasSignature) {
    const stored = await getSignature(db, workspaceId);
    const format = stored ? sniffLogo(stored.bytes) : null;
    if (stored && format) signature = { data: stored.bytes, format: format.pdfFormat };
  }
  return {
    name,
    signature,
    gstin: profile.gstin ?? undefined,
    logo,
    details: sellerDetails(profile),
    paymentDetails: profile.paymentDetails ?? undefined,
    terms: profile.defaultTerms ?? undefined,
    accent: accentOrDefault(profile.accentColor),
  };
}
