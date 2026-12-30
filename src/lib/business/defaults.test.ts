import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { renderToBuffer } from "@react-pdf/renderer";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import { SettingsNav } from "@/components/settings/settings-nav";
import { addDays } from "@/lib/dates";
import { calculateQuote } from "@/lib/money";
import { registerPdfFonts } from "@/lib/pdf/fonts";
import { QuotationPdf } from "@/lib/pdf/quotation-pdf";
import { settingsSections } from "@/lib/settings-sections";
import { defaultsSchema, startingDueDate, startingForm, NO_DEFAULTS } from "./defaults";
import { getBusinessProfile, getDocumentDefaults, getSignature, saveBusinessProfile, saveDocumentDefaults } from "./profile";

let db: AppDb;
let sessionWorkspace: string | null = null;
let role = "owner";
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("@/lib/auth/session", () => ({
  getSessionFromRequest: async () => (sessionWorkspace ? { user: { id: "df0", name: "U", email: "u@example.com" }, workspaceId: sessionWorkspace, role } : null),
  unauthorized: () => Response.json({ error: "Your session has ended. Please sign in again." }, { status: 401 }),
}));

import { PUT as defaultsPut } from "@/app/api/business/defaults/route";
import { DELETE as sigDelete, GET as sigGet, POST as sigPost } from "@/app/api/business/signature/route";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const json = (b: unknown) => new Request("https://app.example.com/x", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) });
const upload = (bytes: Uint8Array) => {
  const body = new FormData();
  body.set("signature", new File([new Uint8Array(bytes)], "s.png", { type: "image/png" }));
  return new Request("https://app.example.com/x", { method: "POST", body });
};

describe("document defaults", () => {
  it("nothing set means today's built-in values", () => {
    expect(startingDueDate("2026-12-30", NO_DEFAULTS, addDays)).toBe("2027-01-14");
    expect(startingForm(NO_DEFAULTS)).toEqual({});
  });
  it("due days: a number, or 0 for no due date", () => {
    expect(startingDueDate("2026-12-30", { ...NO_DEFAULTS, dueDays: 30 }, addDays)).toBe("2027-01-29");
    expect(startingDueDate("2026-12-30", { ...NO_DEFAULTS, dueDays: 0 }, addDays)).toBe("");
  });
  it("a foreign currency starts with no tax unless a tax type was chosen on purpose", () => {
    expect(startingForm({ ...NO_DEFAULTS, currency: "USD" })).toEqual({ currency: "USD", taxKind: "none" });
    expect(startingForm({ dueDays: null, currency: "USD", taxKind: "gst_inter", gstRatePercent: "12" })).toEqual({ currency: "USD", taxKind: "gst_inter", gstRatePercent: "12" });
  });
  it("the form's values are checked", () => {
    const ok = defaultsSchema.parse({ dueDays: "30", currency: "USD", taxKind: "gst_inter", gstRatePercent: "12" });
    expect(ok).toEqual({ dueDays: 30, currency: "USD", taxKind: "gst_inter", gstRatePercent: "12" });
    expect(defaultsSchema.parse({ dueDays: "", currency: "", taxKind: "", gstRatePercent: "" })).toEqual(NO_DEFAULTS);
    for (const bad of [{ dueDays: "-1" }, { dueDays: "400" }, { dueDays: "2.5" }, { dueDays: "abc" }, { currency: "XYZ" }, { taxKind: "vat" }, { gstRatePercent: "7" }]) {
      expect(defaultsSchema.safeParse({ dueDays: "", currency: "", taxKind: "", gstRatePercent: "", ...bad }).success).toBe(false);
    }
  });
});

describe("saving defaults and the signature", () => {
  let ws = "";
  let other = "";
  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    for (const n of ["df0", "df1"]) await db.insert(schema.user).values({ id: n, name: n, email: `${n}@example.com`, emailVerified: true });
    const [a] = await db.insert(schema.workspaces).values({ name: "A", ownerUserId: "df0" }).returning();
    const [b] = await db.insert(schema.workspaces).values({ name: "B", ownerUserId: "df1" }).returning();
    ws = a.id;
    other = b.id;
  });

  const body = { dueDays: "30", currency: "USD", taxKind: "none", gstRatePercent: "5" };
  it("needs a sign-in, a role that may change settings, and valid values", async () => {
    sessionWorkspace = null;
    expect((await defaultsPut(json(body))).status).toBe(401);
    sessionWorkspace = ws;
    role = "member";
    expect((await defaultsPut(json(body))).status).toBe(403);
    role = "owner";
    const bad = await defaultsPut(json({ ...body, dueDays: "999" }));
    expect(bad.status).toBe(422);
    expect((await bad.json()).fields.dueDays).toContain("0 to 365");
  });

  it("saves for the signed-in workspace only, and saving the profile later keeps them", async () => {
    sessionWorkspace = ws;
    expect((await defaultsPut(json(body))).status).toBe(200);
    expect(await getDocumentDefaults(db, ws)).toEqual({ dueDays: 30, currency: "USD", taxKind: "none", gstRatePercent: "5" });
    expect(await getDocumentDefaults(db, other)).toEqual(NO_DEFAULTS);
    await saveBusinessProfile(db, ws, { businessName: "Sample Studio", gstin: null, address: null, city: null, state: null, pincode: null, email: null, phone: null, website: null, paymentDetails: null, upiId: null, defaultTerms: null, accentColor: null });
    expect((await getDocumentDefaults(db, ws)).dueDays).toBe(30);
    await saveDocumentDefaults(db, ws, NO_DEFAULTS);
    expect(await getDocumentDefaults(db, ws)).toEqual(NO_DEFAULTS);
  });

  it("the signature uploads, reads back, and is removed; junk and big files are refused", async () => {
    sessionWorkspace = ws;
    expect((await sigPost(upload(new Uint8Array(PNG)))).status).toBe(200);
    const p = await getBusinessProfile(db, ws);
    expect(p.hasSignature).toBe(true);
    expect(p.hasLogo).toBe(false); // separate from the logo
    const got = await sigGet(new Request("https://app.example.com/x"));
    expect(got.headers.get("Content-Type")).toBe("image/png");
    expect(got.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect((await sigPost(upload(new TextEncoder().encode("<script>alert(1)</script>")))).status).toBe(422);
    expect((await sigPost(upload(new Uint8Array(300 * 1024)))).status).toBe(422);
    sessionWorkspace = other;
    expect((await sigGet(new Request("https://app.example.com/x"))).status).toBe(404); // not another workspace's
    sessionWorkspace = ws;
    role = "accountant";
    expect((await sigPost(upload(new Uint8Array(PNG)))).status).toBe(403);
    role = "owner";
    expect((await sigDelete(new Request("https://app.example.com/x", { method: "DELETE" }))).status).toBe(200);
    expect(await getSignature(db, ws)).toBeNull();
    expect((await getBusinessProfile(db, ws)).hasSignature).toBe(false);
  });
});

describe("the signature on the PDF", () => {
  const result = calculateQuote({ lines: [{ id: "1", quantity: "1", unitPrice: 100_000n }], discount: { kind: "none" }, tax: { kind: "none" } });
  const render = async (kind: "invoice" | "quotation" | "credit_note", signature: boolean) => {
    registerPdfFonts();
    const buf = await renderToBuffer(
      QuotationPdf({ data: { kind, seller: { name: "Sample Studio", details: [], signature: signature ? { data: PNG, format: "png" } : undefined }, clientName: "Sample Retail", title: "T", notes: "", currency: "INR", issueDate: "1 Jan 2026", lines: [{ description: "Work", quantity: "1", unitPrice: 100_000n, amount: 100_000n }], result } }),
    );
    expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
    return buf.length;
  };
  it("is printed on invoices and credit notes, never on quotations", async () => {
    expect(await render("invoice", true)).toBeGreaterThan(await render("invoice", false));
    expect(await render("credit_note", true)).toBeGreaterThan(await render("credit_note", false));
    expect(await render("quotation", true)).toBe(await render("quotation", false));
  });
});

describe("Settings page links", () => {
  const all = { profile: true, einvoice: true, gateway: true, digest: true, activity: true, dataExport: true };
  it("lists every part for the owner, in page order", () => {
    expect(settingsSections(all).map((s) => s.id)).toEqual(["business", "signature", "defaults", "numbering", "einvoice", "payments", "daily-email", "team", "install", "activity", "your-data"]);
  });
  it("lists only what a limited role can see", () => {
    expect(settingsSections({ profile: false, einvoice: false, gateway: false, digest: false, activity: false, dataExport: false }).map((s) => s.id)).toEqual(["team", "install"]);
  });
  it("renders one link per part, and nothing when there are too few to be worth it", () => {
    const html = renderToStaticMarkup(createElement(SettingsNav, { sections: settingsSections(all) }));
    expect(html.match(/<a /g)).toHaveLength(11);
    expect(html).toContain('href="#your-data"');
    expect(renderToStaticMarkup(createElement(SettingsNav, { sections: settingsSections({ ...all, profile: false, einvoice: false, gateway: false, digest: false, activity: false, dataExport: false }) }))).toBe("");
  });
});
