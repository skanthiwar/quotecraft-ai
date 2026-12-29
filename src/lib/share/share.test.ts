import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import { createDocument, deleteDocument, setDocumentStatus } from "@/lib/documents/repo";
import { prepareDocument } from "@/lib/documents/prepare";
import { recordPayment } from "@/lib/payments/repo";

let db: AppDb;
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));

import { loadPublicDocument } from "./public-document";
import { TOKEN_FORMAT, createOrRotateShare, findByToken, getShare, isShareable, recordView, revokeShare } from "./repo";

const form = (price: string) => ({ currency: "INR", lines: [{ id: "a", description: "Design", quantity: "2", unitPrice: price, hsn: "998314" }], discountKind: "none", discountValue: "", taxKind: "gst_intra", gstRatePercent: "18" });
const quote = (price: string) => ({ type: "quotation", issueDate: "2026-12-01", validUntil: "2026-12-31", clientName: "Sample Retail", title: "Site", notes: "Thanks", form: form(price) });
const invoice = (price: string) => ({ type: "invoice", issueDate: "2026-12-01", dueDate: "2099-12-31", clientName: "Sample Retail", title: "Site", notes: "", form: form(price) });

describe("share links (real migrations, in-memory Postgres)", () => {
  const ws: string[] = [];
  const users: string[] = [];

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    for (let i = 0; i < 2; i++) {
      await db.insert(schema.user).values({ id: `sh${i}`, name: "U", email: `sh${i}@example.com`, emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: `sh${i}` }).returning();
      ws.push(w.id);
      users.push(`sh${i}`);
      await db.insert(schema.businessProfiles).values({ workspaceId: w.id, businessName: `Studio ${i}`, paymentDetails: "UPI: studio@bank" });
    }
  });

  async function make(input: unknown, status?: "sent" | "paid" | "void" | "accepted", w = 0) {
    const p = prepareDocument(input);
    if (!p.ok) throw new Error(`bad: ${p.error}`);
    const r = await createDocument(db, ws[w], users[w], p.doc);
    if (!r.ok) throw new Error("create failed");
    if (status) await setDocumentStatus(db, ws[w], r.id, status);
    return r.id;
  }

  it("makes a long random link only for an issued quotation, proposal, invoice or credit note", async () => {
    const id = await make(quote("1000"), "sent");
    const r = await createOrRotateShare(db, ws[0], id);
    if (!r.ok) throw new Error("expected a link");
    expect(r.share.token).toMatch(TOKEN_FORMAT);
    expect(r.share.token).toHaveLength(43);
    expect(isShareable("proposal")).toBe(true);
    expect(isShareable("receipt")).toBe(false);
    expect(await createOrRotateShare(db, ws[0], await make(quote("1000")))).toEqual({ ok: false, reason: "draft" });
    expect(await createOrRotateShare(db, ws[0], await make(invoice("1000"), "void"))).toEqual({ ok: false, reason: "void" });
    const proposal = await createDocument(db, ws[0], users[0], { type: "proposal", title: "P", clientName: "C", clientId: null, currency: null, totalMinor: null, content: { clientName: "C", title: "P", sections: [] } });
    if (!proposal.ok) throw new Error("proposal");
    expect(await createOrRotateShare(db, ws[0], proposal.id)).toEqual({ ok: false, reason: "draft" }); // still a draft
    await setDocumentStatus(db, ws[0], proposal.id, "sent");
    const made = await createOrRotateShare(db, ws[0], proposal.id);
    expect(made.ok).toBe(true);
  });

  it("cannot make or read a link for another workspace's document", async () => {
    const id = await make(quote("1000"), "sent", 1);
    expect(await createOrRotateShare(db, ws[0], id)).toEqual({ ok: false, reason: "not_found" });
    expect(await getShare(db, ws[0], id)).toBeNull();
    const own = await createOrRotateShare(db, ws[1], id);
    if (!own.ok) throw new Error("own");
    expect(await getShare(db, ws[0], id)).toBeNull();
    expect(await revokeShare(db, ws[0], id)).toBe(false);
    expect((await getShare(db, ws[1], id))?.active).toBe(true);
  });

  it("opens only with the exact token; unknown, malformed and short tokens find nothing", async () => {
    const id = await make(quote("1000"), "sent");
    const r = await createOrRotateShare(db, ws[0], id);
    if (!r.ok) throw new Error("link");
    expect((await findByToken(db, r.share.token))?.document.id).toBe(id);
    expect(await findByToken(db, r.share.token.slice(0, 42) + (r.share.token.endsWith("A") ? "B" : "A"))).toBeNull();
    expect(await findByToken(db, "short")).toBeNull();
    expect(await findByToken(db, "x".repeat(43))).toBeNull();
    expect(await findByToken(db, "' OR 1=1 --".padEnd(43, "x"))).toBeNull();
  });

  it("a new link kills the old address and resets the counts; turning off stops it at once", async () => {
    const id = await make(quote("1000"), "sent");
    const a = await createOrRotateShare(db, ws[0], id);
    if (!a.ok) throw new Error("a");
    await recordView(db, a.share.token, null);
    expect((await getShare(db, ws[0], id))?.viewCount).toBe(1);
    const b = await createOrRotateShare(db, ws[0], id);
    if (!b.ok) throw new Error("b");
    expect(b.share.token).not.toBe(a.share.token);
    expect(await findByToken(db, a.share.token)).toBeNull();
    expect((await findByToken(db, b.share.token))?.document.id).toBe(id);
    expect((await getShare(db, ws[0], id))?.viewCount).toBe(0);
    expect(await revokeShare(db, ws[0], id)).toBe(true);
    expect(await findByToken(db, b.share.token)).toBeNull();
    expect(await recordView(db, b.share.token, null)).toBe("ignored");
    const back = await createOrRotateShare(db, ws[0], id);
    expect(back.ok && back.share.active).toBe(true);
  });

  it("stops working when the document is cancelled or deleted", async () => {
    const id = await make(invoice("1000"), "sent");
    const r = await createOrRotateShare(db, ws[0], id);
    if (!r.ok) throw new Error("link");
    await setDocumentStatus(db, ws[0], id, "void");
    expect(await findByToken(db, r.share.token)).toBeNull();
    await setDocumentStatus(db, ws[0], id, "sent");
    expect(await findByToken(db, r.share.token)).not.toBeNull();
    // The app refuses to delete a numbered invoice (it is cancelled instead); this checks the link goes with the row itself.
    expect(await deleteDocument(db, ws[0], id)).toBe(false);
    await db.delete(schema.documents).where(eq(schema.documents.id, id));
    expect(await findByToken(db, r.share.token)).toBeNull();
    expect(await db.select().from(schema.shareLinks).where(eq(schema.shareLinks.documentId, id))).toHaveLength(0);
  });

  it("counts a real view once per visit, not per refresh, and never the owner's own visit", async () => {
    const id = await make(quote("1000"), "sent");
    const r = await createOrRotateShare(db, ws[0], id);
    if (!r.ok) throw new Error("link");
    const t = r.share.token;
    expect((await getShare(db, ws[0], id))?.viewCount).toBe(0);
    expect(await recordView(db, t, ws[0])).toBe("ignored"); // the owner, signed in to the same workspace
    expect(await recordView(db, t, ws[1])).toBe("counted"); // someone signed in elsewhere is just a visitor
    expect(await recordView(db, t, null)).toBe("counted"); // a refresh within 30 minutes: same visit
    let s = await getShare(db, ws[0], id);
    expect(s?.viewCount).toBe(1);
    expect(s?.firstViewedAt).toBeInstanceOf(Date);
    // 31 minutes later it is a new visit
    await db.update(schema.shareLinks).set({ lastViewedAt: new Date(Date.now() - 31 * 60_000) }).where(eq(schema.shareLinks.documentId, id));
    await recordView(db, t, null);
    s = await getShare(db, ws[0], id);
    expect(s?.viewCount).toBe(2);
  });

  it("builds the public page from saved data: figures equal the saved total, and an invoice shows its balance", async () => {
    const id = await make(invoice("10000"), "sent"); // 2 x 10,000 = 20,000 + 18% = 23,600
    const link = await createOrRotateShare(db, ws[0], id);
    if (!link.ok) throw new Error("link");
    let shared = (await findByToken(db, link.share.token))!;
    let pub = (await loadPublicDocument(shared))!;
    expect(pub.pdf.result.total).toBe(shared.document.totalMinor);
    expect(pub.pdf.result.total).toBe(2_360_000n);
    expect(pub.balanceMinor).toBe(2_360_000n);
    expect(pub.pdf.docLabel).toBe("Invoice");
    expect(pub.pdf.seller.name).toBe("Studio 0");
    expect(pub.pdf.seller.paymentDetails).toBe("UPI: studio@bank");
    expect(pub.secondDate).toEqual({ label: "Due date", value: "31 Dec 2099" });
    expect(pub.status).toBe("sent");
    await recordPayment(db, ws[0], users[0], { documentId: id, amountMinor: 1_000_000n, paidOn: "2026-12-05", method: "upi", note: "" });
    shared = (await findByToken(db, link.share.token))!;
    pub = (await loadPublicDocument(shared))!;
    expect(pub.balanceMinor).toBe(1_360_000n);
    expect(pub.pdf.paidMinor).toBe(1_000_000n);
  });

  it("builds a quotation page with its validity and no balance", async () => {
    const id = await make(quote("500"), "sent");
    const link = await createOrRotateShare(db, ws[0], id);
    if (!link.ok) throw new Error("link");
    const pub = (await loadPublicDocument((await findByToken(db, link.share.token))!))!;
    expect(pub.balanceMinor).toBeNull();
    expect(pub.pdf.docLabel).toBe("Quotation");
    expect(pub.secondDate?.label).toBe("Valid until");
    expect(pub.pdf.notes).toBe("Thanks");
  });
});
