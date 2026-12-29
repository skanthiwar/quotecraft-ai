import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { renderToBuffer } from "@react-pdf/renderer";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import { createDocument, setDocumentStatus } from "@/lib/documents/repo";
import { prepareDocument } from "@/lib/documents/prepare";
import { registerPdfFonts } from "@/lib/pdf/fonts";
import { QuotationPdf } from "@/lib/pdf/quotation-pdf";

let db: AppDb;
let sessionWorkspace: string | null = null;
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("@/lib/auth/session", () => ({
  getSessionFromRequest: async () => (sessionWorkspace ? { user: { id: "ap0", name: "U", email: "ap0@example.com" }, workspaceId: sessionWorkspace, role: "owner" } : null),
  unauthorized: () => Response.json({ error: "x" }, { status: 401 }),
}));

import { POST as sharePost } from "@/app/api/documents/[id]/share/route";
import { GET as pdfGet } from "@/app/api/share/[token]/pdf/route";
import { loadPublicDocument } from "./public-document";
import { findByToken } from "./repo";
import { answerQuotation } from "./respond";
import { acceptedBlock } from "./accepted-block";

const form = { currency: "INR", lines: [{ id: "a", description: "Design work", quantity: "2", unitPrice: "10000", hsn: "998314" }], discountKind: "none", discountValue: "", taxKind: "gst_intra", gstRatePercent: "18" };
const ctx = <T>(p: T) => ({ params: Promise.resolve(p) });
const ans = (action: "accepted" | "declined") => ({ action, name: "Ravi Laksh", note: "", ip: null, userAgent: null });

describe("the accepted copy of a quotation PDF (real migrations, in-memory Postgres)", () => {
  let ws = "";
  async function quote() {
    const p = prepareDocument({ type: "quotation", issueDate: "2019-12-01", validUntil: "2099-01-01", clientName: "Laksh", title: "Site build", notes: "", form } as never);
    if (!p.ok) throw new Error("prepare");
    const r = await createDocument(db, ws, "ap0", p.doc);
    if (!r.ok) throw new Error("create");
    await setDocumentStatus(db, ws, r.id, "sent");
    sessionWorkspace = ws;
    const made = await sharePost(new Request("https://a.example/x", { method: "POST" }), ctx({ id: r.id }));
    sessionWorkspace = null;
    return { id: r.id, token: (await made.json()).token as string };
  }
  const pdfOf = async (token: string) => (await loadPublicDocument((await findByToken(db, token))!))!.pdf;

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    await db.insert(schema.user).values({ id: "ap0", name: "U", email: "ap0@example.com", emailVerified: true });
    const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: "ap0" }).returning();
    await db.insert(schema.businessProfiles).values({ workspaceId: w.id, businessName: "Studio Zero" });
    ws = w.id;
  });

  it("a Sent quotation prints exactly as before, with no accepted block", async () => {
    const q = await quote();
    expect((await pdfOf(q.token)).accepted).toBeUndefined();
  });

  it("an accepted quotation carries who, when and the total the client accepted; the total comes from the backend", async () => {
    const q = await quote();
    await answerQuotation(db, q.token, ans("accepted"), null);
    const pdf = await pdfOf(q.token);
    expect(pdf.accepted).toMatchObject({ name: "Ravi Laksh", total: "₹23,600.00", editedAfter: false });
    expect(pdf.accepted?.date).toMatch(/\d{4}/);
  });

  it("a declined quotation, and one the owner reopened, print without the block", async () => {
    const d = await quote();
    await answerQuotation(db, d.token, ans("declined"), null);
    expect((await pdfOf(d.token)).accepted).toBeUndefined();
    const o = await quote();
    await answerQuotation(db, o.token, ans("accepted"), null);
    await setDocumentStatus(db, ws, o.id, "sent");
    expect((await pdfOf(o.token)).accepted).toBeUndefined();
  });

  it("flags an edit made after acceptance, and shows the total that was accepted", async () => {
    const q = await quote();
    await answerQuotation(db, q.token, ans("accepted"), null);
    await db.update(schema.documents).set({ updatedAt: new Date(Date.now() + 60_000) }).where(eq(schema.documents.id, q.id));
    const pdf = await pdfOf(q.token);
    expect(pdf.accepted).toMatchObject({ total: "₹23,600.00", editedAfter: true });
  });

  it("acceptedBlock ignores invoices and is scoped to the workspace", async () => {
    const q = await quote();
    await answerQuotation(db, q.token, ans("accepted"), null);
    const row = (await db.select().from(schema.documents).where(eq(schema.documents.id, q.id)))[0];
    expect(await acceptedBlock(db, ws, { ...row, type: "invoice" })).toBeUndefined();
    expect(await acceptedBlock(db, "00000000-0000-4000-8000-000000000000", row)).toBeUndefined();
  });

  it("the public PDF route still returns a valid one-page PDF once accepted, even with long names", async () => {
    const q = await quote();
    await answerQuotation(db, q.token, { ...ans("accepted"), name: "Averyveryverylong Namewithoutanyspacesatall Surname".repeat(2) }, null);
    const res = await pdfGet(new Request("https://a.example/x"), ctx({ token: q.token }));
    expect(res.status).toBe(200);
    const buf = Buffer.from(await res.arrayBuffer());
    expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
    expect((buf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(1);
  });

  it("the PDF component renders with and without the block", async () => {
    registerPdfFonts();
    const base = await pdfOf((await quote()).token);
    const plain = await renderToBuffer(QuotationPdf({ data: base }));
    const withBlock = await renderToBuffer(QuotationPdf({ data: { ...base, accepted: { name: "R", date: "1 Jan 2026", total: "₹1.00", editedAfter: true } } }));
    expect(plain.length).toBeGreaterThan(1000);
    expect(withBlock.length).toBeGreaterThan(1000);
  });
});
