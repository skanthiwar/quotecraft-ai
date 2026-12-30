import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import { schema, type AppDb } from "@/db";
import { getBusinessProfile, saveBusinessProfile } from "@/lib/business/profile";
import { profileSchema } from "@/lib/business/validation";
import { documentEmailMessage } from "@/lib/email/document-email";
import { invitationEmail, verificationEmail } from "@/lib/email/templates";
import { pdfAccent } from "@/lib/pdf/seller";
import {
  ACCENT_PRESETS,
  DEFAULT_ACCENT,
  MIN_CONTRAST_ON_WHITE,
  accentOrDefault,
  accentProblem,
  accentStyle,
  contrastOnWhite,
  darken,
} from "./accent";

describe("accent colour rules", () => {
  it("every preset is usable and the first is the default", () => {
    expect(ACCENT_PRESETS[0].hex).toBe(DEFAULT_ACCENT);
    for (const p of ACCENT_PRESETS) {
      expect(accentProblem(p.hex), p.name).toBeNull();
      expect(contrastOnWhite(p.hex), p.name).toBeGreaterThanOrEqual(MIN_CONTRAST_ON_WHITE);
    }
  });
  it("refuses bad shapes and colours that are too light", () => {
    for (const bad of ["", "red", "#12345", "#GGGGGG", "1D2124", "#1D21245"]) expect(accentProblem(bad), bad).toMatch(/Enter a colour/);
    for (const light of ["#FFFFFF", "#FFD700", "#00C2A8", "#A0A0A0"]) expect(accentProblem(light), light).toMatch(/too light/);
  });
  it("falls back to the default for anything unusable", () => {
    expect(accentOrDefault(null)).toBe(DEFAULT_ACCENT);
    expect(accentOrDefault("")).toBe(DEFAULT_ACCENT);
    expect(accentOrDefault("#FFFF00")).toBe(DEFAULT_ACCENT);
    expect(accentOrDefault("<script>")).toBe(DEFAULT_ACCENT);
    expect(accentOrDefault("#00573d")).toBe("#00573D");
  });
  it("darkens and builds page variables only for a custom colour", () => {
    expect(darken("#FFFFFF", 0.5)).toBe("#808080");
    expect(accentStyle(null)).toBeUndefined();
    expect(accentStyle(DEFAULT_ACCENT)).toBeUndefined();
    expect(accentStyle("#FFFF00")).toBeUndefined();
    const s = accentStyle("#00573D")!;
    expect(s["--color-indigo"]).toBe("#00573D");
    expect(s["--color-link"]).toBe("#00573D");
    expect(s["--color-indigo-hover"]).toBe(darken("#00573D"));
  });
  it("pdfAccent is safe", () => {
    expect(pdfAccent({})).toBe(DEFAULT_ACCENT);
    expect(pdfAccent({ accent: "#7A1F2B" })).toBe("#7A1F2B");
  });
});

describe("accent in the profile form schema", () => {
  const base = { businessName: "Sample Studio", gstin: "", address: "", city: "", state: "", pincode: "", email: "", phone: "", website: "", paymentDetails: "", defaultTerms: "" };
  it("blank means default (null); valid is uppercased; bad is rejected with a message", () => {
    expect(profileSchema.parse({ ...base }).accentColor).toBeUndefined(); // missing = leave the saved colour alone
    expect(profileSchema.parse({ ...base, accentColor: "" }).accentColor).toBeNull();
    expect(profileSchema.parse({ ...base, accentColor: " #00573d " }).accentColor).toBe("#00573D");
    const light = profileSchema.safeParse({ ...base, accentColor: "#FFFF00" });
    expect(light.success).toBe(false);
    const bad = profileSchema.safeParse({ ...base, accentColor: "green" });
    expect(bad.success).toBe(false);
  });
});

const FULL = { businessName: "Sample Studio", gstin: "", address: "", city: "", state: "", pincode: "", email: "", phone: "", website: "", paymentDetails: "", defaultTerms: "" };

describe("accent storage (real migrations)", () => {
  let db: AppDb;
  let ws: string;
  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    await db.insert(schema.user).values({ id: "a1", name: "U", email: "a1@example.com", emailVerified: true });
    const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: "a1" }).returning();
    ws = w.id;
  });
  it("a save that does not mention the colour keeps it; only an explicit blank clears it", async () => {
    await saveBusinessProfile(db, ws, profileSchema.parse({ ...FULL, accentColor: "#1F3A5F" }));
    const { accentColor: _omit, ...withoutColour } = FULL as typeof FULL & { accentColor?: string };
    void _omit;
    await saveBusinessProfile(db, ws, profileSchema.parse({ ...withoutColour, businessName: "Renamed Studio" }));
    const p = await getBusinessProfile(db, ws);
    expect(p.businessName).toBe("Renamed Studio");
    expect(p.accentColor).toBe("#1F3A5F");
    await saveBusinessProfile(db, ws, profileSchema.parse({ ...FULL, accentColor: "" }));
    expect((await getBusinessProfile(db, ws)).accentColor).toBeNull();
  });
  it("a first save with no colour at all leaves it unset", async () => {
    await db.insert(schema.user).values({ id: "a2", name: "U", email: "a2@example.com", emailVerified: true });
    const [w2] = await db.insert(schema.workspaces).values({ name: "W2", ownerUserId: "a2" }).returning();
    await saveBusinessProfile(db, w2.id, profileSchema.parse({ ...FULL }));
    expect((await getBusinessProfile(db, w2.id)).accentColor).toBeNull();
  });
  it("defaults to none, saves, changes and clears", async () => {
    expect((await getBusinessProfile(db, ws)).accentColor).toBeNull();
    await saveBusinessProfile(db, ws, profileSchema.parse({ ...FULL, accentColor: "#7a1f2b" }));
    expect((await getBusinessProfile(db, ws)).accentColor).toBe("#7A1F2B");
    await saveBusinessProfile(db, ws, profileSchema.parse({ ...FULL, accentColor: "#00573D" }));
    expect((await getBusinessProfile(db, ws)).accentColor).toBe("#00573D");
    await saveBusinessProfile(db, ws, profileSchema.parse({ ...FULL, accentColor: "" }));
    expect((await getBusinessProfile(db, ws)).accentColor).toBeNull();
  });
});

describe("accent in client emails", () => {
  const input = {
    businessName: "Sample Studio", docLabel: "Invoice", number: "INV-1", clientName: "Sample Retail",
    facts: [{ label: "Balance due", value: "₹100.00" }], message: "Thanks", url: "https://example.com/s/x", replyTo: "hi@example.com", hasPdf: true,
  };
  it("uses the business colour as a solid when custom", () => {
    const { html } = documentEmailMessage({ ...input, accent: "#7A1F2B" });
    expect(html).toContain("#7A1F2B");
  });
  it("keeps the QuoteCraft look when default or missing", () => {
    const none = documentEmailMessage(input).html;
    const def = documentEmailMessage({ ...input, accent: DEFAULT_ACCENT }).html;
    expect(def).toBe(none);
    expect(none).not.toContain("#7A1F2B");
    expect(none).toContain("linear-gradient");
  });
  it("an unusable stored colour never reaches the email", () => {
    expect(documentEmailMessage({ ...input, accent: "#FFFF00" }).html).toBe(documentEmailMessage(input).html);
  });
  it("QuoteCraft's own emails are never re-coloured", () => {
    const v = verificationEmail({ to: "a@example.com", name: "A", url: "https://example.com/v" }).html;
    const i = invitationEmail({ to: "a@example.com", workspaceName: "W", inviterName: "B", roleLabel: "Member", url: "https://example.com/i", days: 7 } as never).html;
    for (const h of [v, i]) expect(h).toContain("linear-gradient");
  });
});
