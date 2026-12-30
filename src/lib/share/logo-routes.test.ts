import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import { saveLogo } from "@/lib/business/profile";
import { createDocument, setDocumentStatus } from "@/lib/documents/repo";
import { prepareDocument } from "@/lib/documents/prepare";
import { documentEmailMessage } from "@/lib/email/document-email";
import { reminderEmailMessage } from "@/lib/email/reminder-email";
import { shareLogoUrl } from "@/lib/email/templates";
import { createOrRotatePortal } from "@/lib/portal/repo";
import { PublicLogo } from "@/components/share/public-logo";

let db: AppDb;
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));

import { GET as shareLogo } from "@/app/api/share/[token]/logo/route";
import { GET as portalLogo } from "@/app/api/portal/[token]/logo/route";
import { ensureShare } from "./repo";

const ctx = (token: string) => ({ params: Promise.resolve({ token }) });
const req = () => new Request("https://app.example.com/x");
// A real 1x1 PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const form = { currency: "INR", lines: [{ id: "a", description: "Work", quantity: "1", unitPrice: "1000", hsn: "" }], discountKind: "none", discountValue: "", taxKind: "none", gstRatePercent: "" };

describe("the logo on client-facing pages", () => {
  let wsA = "";
  let wsB = "";
  let tokenA = "";
  let tokenB = "";
  let portalA = "";

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    const ids: string[] = [];
    for (const n of ["lg0", "lg1"]) {
      await db.insert(schema.user).values({ id: n, name: "U", email: `${n}@example.com`, emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: n, ownerUserId: n }).returning();
      ids.push(w.id);
      await db.insert(schema.businessProfiles).values({ workspaceId: w.id, businessName: `Studio ${n}` });
    }
    [wsA, wsB] = ids;
    await saveLogo(db, wsA, { bytes: PNG, mime: "image/png" });
    for (const [ws, user] of [[wsA, "lg0"], [wsB, "lg1"]] as const) {
      const p = prepareDocument({ type: "invoice", issueDate: "2026-12-01", dueDate: "2027-01-01", clientName: "Sample Retail", title: "Build", notes: "", form });
      if (!p.ok) throw new Error("prepare");
      const r = await createDocument(db, ws, user, p.doc);
      if (!r.ok) throw new Error("create");
      await setDocumentStatus(db, ws, r.id, "sent");
      const t = await ensureShare(db, ws, r.id);
      if (ws === wsA) tokenA = t!;
      else tokenB = t!;
    }
    const [cl] = await db.insert(schema.clients).values({ workspaceId: wsA, name: "Sample Retail" }).returning();
    const portal = await createOrRotatePortal(db, wsA, cl.id);
    if (!portal.ok) throw new Error("portal");
    portalA = portal.portal.token;
  });

  it("a share link gives only its own business's logo, as an image that cannot be sniffed into something else", async () => {
    const res = await shareLogo(req(), ctx(tokenA));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array(PNG));
  });

  it("a business without a logo, an unknown token and a junk token all get a plain 404", async () => {
    expect((await shareLogo(req(), ctx(tokenB))).status).toBe(404);
    expect((await shareLogo(req(), ctx("x".repeat(43)))).status).toBe(404);
    expect((await shareLogo(req(), ctx("../../etc"))).status).toBe(404);
  });

  it("the client portal link gives its own business's logo too", async () => {
    const res = await portalLogo(req(), ctx(portalA));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect((await portalLogo(req(), ctx("nope"))).status).toBe(404);
  });

  it("the page logo shows only when there is one", () => {
    expect(renderToStaticMarkup(createElement(PublicLogo, { src: null, name: "Studio" }))).toBe("");
    const html = renderToStaticMarkup(createElement(PublicLogo, { src: "/api/share/abc/logo", name: "Studio" }));
    expect(html).toContain('src="/api/share/abc/logo"');
    expect(html).toContain('alt="Studio logo"');
  });
});

describe("the logo in client emails", () => {
  const base = { businessName: "Sample Studio", docLabel: "Invoice", number: "INV-1", clientName: "Sample Retail", url: "https://app.example.com/share/abc123", replyTo: "b@example.com" };
  const doc = { ...base, facts: [{ label: "Total", value: "₹1,000.00" }], message: "", hasPdf: true };
  const rem = { ...base, balance: "₹1,000.00", dueLabel: null, daysOverdue: 0, message: "" };

  it("is at the top of the white card when the business has one, using the link's own logo address", () => {
    for (const html of [documentEmailMessage({ ...doc, hasLogo: true }).html, reminderEmailMessage({ ...rem, hasLogo: true }).html]) {
      expect(html).toContain('<img src="https://app.example.com/api/share/abc123/logo"');
      expect(html.indexOf("<img")).toBeGreaterThan(html.indexOf('bgcolor="#FFFFFF"'));
    }
  });

  it("is left out when there is no logo", () => {
    expect(documentEmailMessage(doc).html).not.toContain("<img");
    expect(reminderEmailMessage(rem).html).not.toContain("<img");
  });

  it("only builds the address from a share link", () => {
    expect(shareLogoUrl("https://a.example/share/tok")).toBe("https://a.example/api/share/tok/logo");
    expect(shareLogoUrl("https://a.example/portal/tok")).toBeNull();
  });
});
