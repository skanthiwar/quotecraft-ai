import { eq } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import type { ProfileData } from "./validation";

const { businessProfiles: t } = schema;

export interface BusinessProfile extends ProfileData {
  hasLogo: boolean;
  logoUpdatedAt: Date | null;
}

const EMPTY: BusinessProfile = {
  businessName: "",
  gstin: null,
  address: null,
  city: null,
  state: null,
  pincode: null,
  email: null,
  phone: null,
  website: null,
  paymentDetails: null,
  upiId: null,
  defaultTerms: null,
  accentColor: null,
  hasLogo: false,
  logoUpdatedAt: null,
};

/** The profile WITHOUT the logo bytes (cheap). Always scoped to one workspace. */
export async function getBusinessProfile(db: AppDb, workspaceId: string): Promise<BusinessProfile> {
  const [row] = await db
    .select({
      businessName: t.businessName,
      gstin: t.gstin,
      address: t.address,
      city: t.city,
      state: t.state,
      pincode: t.pincode,
      email: t.email,
      phone: t.phone,
      website: t.website,
      paymentDetails: t.paymentDetails,
      upiId: t.upiId,
      defaultTerms: t.defaultTerms,
      accentColor: t.accentColor,
      logoMime: t.logoMime,
      logoUpdatedAt: t.logoUpdatedAt,
    })
    .from(t)
    .where(eq(t.workspaceId, workspaceId))
    .limit(1);
  if (!row) return EMPTY;
  const { logoMime, ...rest } = row;
  return { ...rest, hasLogo: logoMime !== null };
}

export async function saveBusinessProfile(db: AppDb, workspaceId: string, data: ProfileData): Promise<void> {
  const values = { ...data, updatedAt: new Date() };
  await db
    .insert(t)
    .values({ workspaceId, ...values })
    .onConflictDoUpdate({ target: t.workspaceId, set: values });
}

export interface StoredLogo {
  bytes: Buffer;
  mime: "image/png" | "image/jpeg";
}

export async function getLogo(db: AppDb, workspaceId: string): Promise<StoredLogo | null> {
  const [row] = await db
    .select({ data: t.logoData, mime: t.logoMime })
    .from(t)
    .where(eq(t.workspaceId, workspaceId))
    .limit(1);
  if (!row?.data || !row.mime) return null;
  return { bytes: row.data, mime: row.mime as StoredLogo["mime"] };
}

export async function saveLogo(db: AppDb, workspaceId: string, logo: StoredLogo): Promise<void> {
  const now = new Date();
  const values = { logoData: logo.bytes, logoMime: logo.mime, logoUpdatedAt: now, updatedAt: now };
  await db
    .insert(t)
    .values({ workspaceId, ...values })
    .onConflictDoUpdate({ target: t.workspaceId, set: values });
}

export async function removeLogo(db: AppDb, workspaceId: string): Promise<void> {
  await db
    .update(t)
    .set({ logoData: null, logoMime: null, logoUpdatedAt: null, updatedAt: new Date() })
    .where(eq(t.workspaceId, workspaceId));
}
