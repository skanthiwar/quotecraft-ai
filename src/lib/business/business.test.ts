import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import { schema, type AppDb } from "@/db";
import { gstinCheckChar, isValidGstin } from "./gstin";
import { checkLogo, MAX_LOGO_BYTES } from "./logo";
import { getBusinessProfile, getLogo, removeLogo, saveBusinessProfile, saveLogo } from "./profile";
import { profileSchema } from "./validation";

// Real-format GSTIN built with the official algorithm (not a registered number).
const body14 = "27AAPFU0939F1Z";
const VALID = body14 + gstinCheckChar(body14);

describe("GSTIN", () => {
  it("accepts a correct GSTIN, in any case and with spaces", () => {
    expect(isValidGstin(VALID)).toBe(true);
    expect(isValidGstin(` ${VALID.toLowerCase()} `)).toBe(true);
  });
  it("rejects a wrong check character", () => {
    const wrong = VALID.slice(0, 14) + (VALID[14] === "A" ? "B" : "A");
    expect(isValidGstin(wrong)).toBe(false);
  });
  it("rejects bad shape, length and state code", () => {
    expect(isValidGstin("")).toBe(false);
    expect(isValidGstin("27AAPFU0939F1Z")).toBe(false);
    expect(isValidGstin("00" + VALID.slice(2))).toBe(false);
    expect(isValidGstin("ABCDEFGHIJKLMNO")).toBe(false);
  });
});

describe("logo checks", () => {
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const jpg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
  it("accepts PNG and JPEG by content", () => {
    expect(checkLogo(png)).toMatchObject({ ok: true, format: { mime: "image/png" } });
    expect(checkLogo(jpg)).toMatchObject({ ok: true, format: { mime: "image/jpeg" } });
  });
  it("rejects SVG, text, empty and oversize files", () => {
    expect(checkLogo(new TextEncoder().encode("<svg onload=alert(1)></svg>")).ok).toBe(false);
    expect(checkLogo(new TextEncoder().encode("GIF89a")).ok).toBe(false);
    expect(checkLogo(new Uint8Array()).ok).toBe(false);
    const big = new Uint8Array(MAX_LOGO_BYTES + 1);
    big.set(png);
    expect(checkLogo(big).ok).toBe(false);
  });
});

describe("profile validation", () => {
  const base = { businessName: "Sample Studio", gstin: "", address: "", city: "", state: "", pincode: "", email: "", phone: "", website: "", paymentDetails: "", defaultTerms: "" };
  it("turns blanks into null and uppercases the GSTIN", () => {
    const r = profileSchema.parse({ ...base, gstin: VALID.toLowerCase() });
    expect(r.gstin).toBe(VALID);
    expect(r.address).toBeNull();
    expect(r.email).toBeNull();
    expect(r.paymentDetails).toBeNull();
  });
  it("requires a business name and rejects bad GSTIN, PIN, email, phone", () => {
    expect(profileSchema.safeParse({ ...base, businessName: "  " }).success).toBe(false);
    expect(profileSchema.safeParse({ ...base, gstin: "27AAPFU0939F1ZX" }).success).toBe(false);
    expect(profileSchema.safeParse({ ...base, pincode: "12345" }).success).toBe(false);
    expect(profileSchema.safeParse({ ...base, email: "nope" }).success).toBe(false);
    expect(profileSchema.safeParse({ ...base, phone: "call me" }).success).toBe(false);
  });
});

describe("profile storage (real migrations, in-memory Postgres)", () => {
  let db: AppDb;
  const workspaces: string[] = [];

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    for (let i = 0; i < 2; i++) {
      const id = `u${i}`;
      await db.insert(schema.user).values({ id, name: "U", email: `u${i}@example.com`, emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: id }).returning();
      workspaces.push(w.id);
    }
  });

  const data = profileSchema.parse({ businessName: "Sample Studio", gstin: VALID, address: "1 MG Road", city: "Pune", state: "Maharashtra", pincode: "411001", email: "hi@samplestudio.example", phone: "+91 98765 43210", website: "", paymentDetails: "Bank: Example Bank\nIFSC: EXAM0001234", defaultTerms: "50% advance." });

  it("returns an empty profile when none exists", async () => {
    expect(await getBusinessProfile(db, workspaces[0])).toMatchObject({ businessName: "", hasLogo: false });
  });

  it("saves and updates (upsert), keeping one row per workspace", async () => {
    await saveBusinessProfile(db, workspaces[0], data);
    await saveBusinessProfile(db, workspaces[0], { ...data, businessName: "Sample Studio LLP" });
    const p = await getBusinessProfile(db, workspaces[0]);
    expect(p.businessName).toBe("Sample Studio LLP");
    expect(p.gstin).toBe(VALID);
    expect(p.paymentDetails).toContain("IFSC");
    expect(p.defaultTerms).toBe("50% advance.");
    expect((await db.select().from(schema.businessProfiles)).length).toBe(1);
  });

  it("stores the logo bytes exactly, and saving the profile does not erase it", async () => {
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 250, 255]);
    await saveLogo(db, workspaces[0], { bytes, mime: "image/png" });
    await saveBusinessProfile(db, workspaces[0], data);
    const logo = await getLogo(db, workspaces[0]);
    expect(logo?.mime).toBe("image/png");
    expect(Buffer.compare(logo!.bytes, bytes)).toBe(0);
    expect((await getBusinessProfile(db, workspaces[0])).hasLogo).toBe(true);
  });

  it("keeps workspaces isolated", async () => {
    expect(await getLogo(db, workspaces[1])).toBeNull();
    expect((await getBusinessProfile(db, workspaces[1])).businessName).toBe("");
  });

  it("removes the logo only", async () => {
    await removeLogo(db, workspaces[0]);
    expect(await getLogo(db, workspaces[0])).toBeNull();
    expect((await getBusinessProfile(db, workspaces[0])).businessName).toBe("Sample Studio");
  });

  it("lets a logo be uploaded before any profile exists", async () => {
    await saveLogo(db, workspaces[1], { bytes: Buffer.from([0xff, 0xd8, 0xff, 1]), mime: "image/jpeg" });
    expect((await getBusinessProfile(db, workspaces[1])).hasLogo).toBe(true);
  });
});
