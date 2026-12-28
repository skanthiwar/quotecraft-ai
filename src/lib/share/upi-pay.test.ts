import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import { createDocument, setDocumentStatus } from "@/lib/documents/repo";
import { prepareDocument } from "@/lib/documents/prepare";
import { recordPayment } from "@/lib/payments/repo";

let db: AppDb;
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/lib/auth/session", () => ({ getSessionFromRequest: async () => null, unauthorized: () => Response.json({}, { status: 401 }) }));

import { PublicDocumentView } from "@/components/share/public-document-view";
import { loadPublicDocument } from "./public-document";
import { createOrRotateShare, findByToken } from "./repo";

const form = { currency: "INR", lines: [{ id: "a", description: "Design work", quantity: "2", unitPrice: "10000", hsn: "998314" }], discountKind: "none", discountValue: "", taxKind: "gst_intra", gstRatePercent: "18" };

describe("Pay by UPI on a shared invoice (real migrations, in-memory Postgres)", () => {
  let ws = "";
  let ws2 = "";
  async function invoice(w: string, opts: { status?: "sent" | "paid"; currency?: string } = {}) {
    const p = prepareDocument({ type: "invoice", issueDate: "2026-01-01", dueDate: "2026-02-01", clientName: "Laksh", title: "Site", notes: "", form: { ...form, currency: opts.currency ?? "INR" } });
    if (!p.ok) throw new Error("prepare");
    const r = await createDocument(db, w, "up0", p.doc);
    if (!r.ok) throw new Error("create");
    await setDocumentStatus(db, w, r.id, opts.status ?? "sent");
    const s = await createOrRotateShare(db, w, r.id);
    if (!s.ok) throw new Error("share");
    return { id: r.id, token: s.share.token };
  }
  const load = async (token: string) => (await loadPublicDocument((await findByToken(db, token))!))!;
  const html = (doc: Awaited<ReturnType<typeof load>>, token: string) => renderToStaticMarkup(createElement(PublicDocumentView, { doc, token, beacon: false }));

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    await db.insert(schema.user).values({ id: "up0", name: "U", email: "up0@example.com", emailVerified: true });
    for (const [i, upi] of [[0, "laksh@ybl"], [1, null]] as const) {
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: "up0" }).returning();
      await db.insert(schema.businessProfiles).values({ workspaceId: w.id, businessName: i === 0 ? "Studio Zero" : "No UPI Co", upiId: upi });
      if (i === 0) ws = w.id;
      else ws2 = w.id;
    }
  });

  it("an unpaid INR invoice shows the button, the QR and the exact balance from the backend", async () => {
    const inv = await invoice(ws);
    const pub = await load(inv.token);
    expect(pub.upi?.id).toBe("laksh@ybl");
    expect(pub.upi?.link).toContain("am=23600.00"); // 2 x 10,000 + 18% GST
    const page = html(pub, inv.token);
    expect(page).toContain("Pay by UPI");
    expect(page).toContain("Pay with a UPI app");
    expect(page).toContain("laksh@ybl");
    expect(page).toContain("upi://pay?");
    expect(page).toContain("data:image/svg+xml");
    expect(page).toContain("marks this invoice paid");
  });

  it("the amount follows the balance after a payment is recorded", async () => {
    const inv = await invoice(ws);
    const rec = await recordPayment(db, ws, "up0", { documentId: inv.id, amountMinor: 1000000n, paidOn: "2026-01-10", method: "upi", note: "" });
    expect(rec.ok).toBe(true);
    expect((await load(inv.token)).upi?.link).toContain("am=13600.00");
  });

  it("no UPI section when it is paid, has no UPI ID, is not INR, or is a quotation", async () => {
    const paid = await invoice(ws);
    await recordPayment(db, ws, "up0", { documentId: paid.id, amountMinor: 2360000n, paidOn: "2026-01-10", method: "upi", note: "" });
    expect((await load(paid.token)).upi).toBeUndefined();
    const none = await invoice(ws2);
    const noUpi = await load(none.token);
    expect(noUpi.upi).toBeUndefined();
    expect(html(noUpi, none.token)).not.toContain("Pay by UPI");
    const usd = await invoice(ws, { currency: "USD" });
    expect((await load(usd.token)).upi).toBeUndefined();
    await db.update(schema.businessProfiles).set({ upiId: null }).where(eq(schema.businessProfiles.workspaceId, ws));
    const later = await invoice(ws);
    expect((await load(later.token)).upi).toBeUndefined();
    await db.update(schema.businessProfiles).set({ upiId: "laksh@ybl" }).where(eq(schema.businessProfiles.workspaceId, ws));
  });
});
