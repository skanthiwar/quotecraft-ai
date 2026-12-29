import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import { createDocument, setDocumentStatus } from "@/lib/documents/repo";
import { prepareDocument } from "@/lib/documents/prepare";

let db: AppDb;
let sessionWorkspace: string | null = null;
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/lib/auth/session", () => ({
  getSessionFromRequest: async () => (sessionWorkspace ? { user: { id: "rt0", name: "U", email: "u@example.com" }, workspaceId: sessionWorkspace, role: "owner" } : null),
  unauthorized: () => Response.json({ error: "Your session has ended. Please sign in again." }, { status: 401 }),
}));

import { PublicDocumentView } from "@/components/share/public-document-view";
import { GET as pdfGet } from "@/app/api/share/[token]/pdf/route";
import { POST as viewPost } from "@/app/api/share/[token]/view/route";
import { DELETE as shareDelete, POST as sharePost } from "@/app/api/documents/[id]/share/route";
import { loadPublicDocument } from "./public-document";
import { findByToken, getShare } from "./repo";

const form = { currency: "INR", lines: [{ id: "a", description: "Design work", quantity: "2", unitPrice: "10000", hsn: "998314" }], discountKind: "none", discountValue: "", taxKind: "gst_intra", gstRatePercent: "18" };
const ctx = <T>(p: T) => ({ params: Promise.resolve(p) });
const req = (method = "GET") => new Request("https://app.example.com/x", { method });

describe("share routes and page", () => {
  let wsId = "";
  let otherWs = "";
  let invoiceId = "";

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    await db.insert(schema.user).values({ id: "rt0", name: "U", email: "rt0@example.com", emailVerified: true });
    const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: "rt0" }).returning();
    wsId = w.id;
    await db.insert(schema.user).values({ id: "rt1", name: "V", email: "rt1@example.com", emailVerified: true });
    const [w2] = await db.insert(schema.workspaces).values({ name: "W2", ownerUserId: "rt1" }).returning();
    otherWs = w2.id;
    await db.insert(schema.businessProfiles).values({ workspaceId: wsId, businessName: "Studio Zero", paymentDetails: "UPI: studio@bank" });
    const p = prepareDocument({ type: "invoice", issueDate: "2019-12-01", dueDate: "2020-01-01", clientName: "Sample Retail", title: "Site build", notes: "Thanks for your business", form });
    if (!p.ok) throw new Error("prepare");
    const r = await createDocument(db, wsId, "rt0", p.doc);
    if (!r.ok) throw new Error("create");
    invoiceId = r.id;
    await setDocumentStatus(db, wsId, invoiceId, "sent");
  });

  it("owner routes need a signed-in user and only touch the user's own documents", async () => {
    sessionWorkspace = null;
    expect((await sharePost(req("POST"), ctx({ id: invoiceId }))).status).toBe(401);
    expect((await shareDelete(req("DELETE"), ctx({ id: invoiceId }))).status).toBe(401);
    sessionWorkspace = otherWs;
    expect((await sharePost(req("POST"), ctx({ id: invoiceId }))).status).toBe(404);
    expect((await sharePost(req("POST"), ctx({ id: "not-a-uuid" }))).status).toBe(404);
    expect(await getShare(db, wsId, invoiceId)).toBeNull();
  });

  let token = "";
  it("the owner makes a link, and the public PDF and page work with it", async () => {
    sessionWorkspace = wsId;
    const made = await sharePost(req("POST"), ctx({ id: invoiceId }));
    expect(made.status).toBe(200);
    token = (await made.json()).token;
    expect(token).toHaveLength(43);

    const pdf = await pdfGet(req(), ctx({ token }));
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    expect(pdf.headers.get("x-robots-tag")).toBe("noindex");
    expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");

    const pub = (await loadPublicDocument((await findByToken(db, token))!))!;
    const html = renderToStaticMarkup(createElement(PublicDocumentView, { doc: pub, token, beacon: false }));
    expect(html).toContain("Studio Zero");
    expect(html).toContain("Sample Retail");
    expect(html).toContain("₹23,600.00"); // 2 x 10,000 + 18% GST
    expect(html).toContain("Design work");
    expect(html).toContain("998314");
    expect(html).toContain("Overdue"); // due 2020
    expect(html).toContain("UPI: studio@bank");
    expect(html).toContain(`/api/share/${token}/pdf`);
    expect(html).not.toContain("rt0@example.com");
  });

  it("counts a real view from the page, and ignores the owner's own", async () => {
    sessionWorkspace = null;
    expect((await viewPost(req("POST"), ctx({ token }))).status).toBe(204);
    expect((await getShare(db, wsId, invoiceId))?.viewCount).toBe(1);
    sessionWorkspace = wsId;
    await viewPost(req("POST"), ctx({ token }));
    expect((await getShare(db, wsId, invoiceId))?.viewCount).toBe(1);
    sessionWorkspace = null;
    expect((await viewPost(req("POST"), ctx({ token: "nope" }))).status).toBe(204); // same answer: nothing is revealed
  });

  it("turning the link off ends public access at once", async () => {
    sessionWorkspace = wsId;
    expect((await shareDelete(req("DELETE"), ctx({ id: invoiceId }))).status).toBe(200);
    sessionWorkspace = null;
    expect((await pdfGet(req(), ctx({ token }))).status).toBe(404);
    expect(await findByToken(db, token)).toBeNull();
  });

  it("limits PDF downloads per link", async () => {
    sessionWorkspace = wsId;
    const t = (await (await sharePost(req("POST"), ctx({ id: invoiceId }))).json()).token as string;
    sessionWorkspace = null;
    const codes: number[] = [];
    for (let i = 0; i < 22; i++) codes.push((await pdfGet(req(), ctx({ token: t }))).status);
    // 20 a minute per link; one download was already used by the earlier test (a new link keeps the same limiter).
    expect(codes.slice(0, 19).every((c) => c === 200)).toBe(true);
    expect(codes.slice(19)).toEqual([429, 429, 429]);
  }, 60_000);
});
