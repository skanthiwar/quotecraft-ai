import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { renderToBuffer } from "@react-pdf/renderer";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { schema, type AppDb } from "@/db";
import { createDocument, setDocumentStatus } from "@/lib/documents/repo";
import { prepareDocument } from "@/lib/documents/prepare";
import { buildDigest } from "@/lib/email/owner-digest";
import { digestIsEmpty, digestMessage } from "@/lib/email/owner-digest-email";
import { combinedReminderMessage, FIRM_AFTER_DAYS } from "@/lib/email/combined-reminder-email";
import { registerPdfFonts } from "@/lib/pdf/fonts";
import { QuotationPdf } from "@/lib/pdf/quotation-pdf";
import { calculateQuote } from "@/lib/money";
import { createOrRotateShare, findByToken } from "@/lib/share/repo";
import { loadPublicDocument } from "@/lib/share/public-document";
import { OnlinePaymentsList } from "@/components/invoices/online-payments-list";
import { listClaims, recordClaim, submitPaymentClaim } from "./claims";
import { resolveGatewayPayment } from "./gateway";
import { upiPayLink, upiQrPng } from "./upi";
import { listPayments } from "./repo";

let db: AppDb;
let sessionWorkspace: string | null = null;
let sessionUser = "sb0";
vi.mock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), getDb: () => db }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/lib/auth/session", () => ({
  getSessionFromRequest: async () => (sessionWorkspace ? { user: { id: sessionUser, name: "U", email: `${sessionUser}@example.com` }, workspaceId: sessionWorkspace, role: "owner" } : null),
  unauthorized: () => Response.json({ error: "Your session has ended. Please sign in again." }, { status: 401 }),
}));
import { POST as claimRoute } from "@/app/api/invoices/[id]/payment-claims/[claimId]/route";
import { POST as resolveRoute } from "@/app/api/invoices/[id]/online-payments/[paymentId]/route";

const form = { currency: "INR", lines: [{ id: "a", description: "Design work", quantity: "2", unitPrice: "10000" }], discountKind: "none", discountValue: "", taxKind: "gst_intra", gstRatePercent: "18" };
const TODAY = "2026-12-28";

describe("small batch (real migrations, in-memory Postgres)", () => {
  let n = 0;
  async function owner(upiId?: string) {
    n += 1;
    sessionUser = `sb${n}`;
    await db.insert(schema.user).values({ id: sessionUser, name: "U", email: `${sessionUser}@example.com`, emailVerified: true });
    const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: sessionUser }).returning();
    await db.insert(schema.businessProfiles).values({ workspaceId: w.id, businessName: "Studio Zero", upiId: upiId ?? null });
    sessionWorkspace = w.id;
    return { ws: w.id, user: sessionUser };
  }
  async function invoice(ws: string, user: string) {
    const p = prepareDocument({ type: "invoice", issueDate: "2026-12-01", dueDate: "2026-12-30", clientName: "Sample Retail", title: "Site", notes: "", form } as never);
    if (!p.ok) throw new Error("prepare");
    const r = await createDocument(db, ws, user, p.doc);
    if (!r.ok) throw new Error("create");
    await setDocumentStatus(db, ws, r.id, "sent");
    const sh = await createOrRotateShare(db, ws, r.id);
    if (!sh.ok) throw new Error("share");
    return { id: r.id, token: sh.share.token as string };
  }
  async function claim(token: string, amountMinor = 2360000n) {
    const r = await submitPaymentClaim(db, token, { name: "Ravi", amountMinor, paidOn: "2026-12-27", reference: "UTR1" }, null, TODAY);
    if (!r.ok) throw new Error("claim " + r.reason);
    return r.claim.id;
  }

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
  });
  beforeEach(() => {
    sessionWorkspace = null;
  });
  afterEach(() => vi.unstubAllGlobals());

  describe("1. UPI QR in the invoice PDF", () => {
    it("is added for an unpaid rupee invoice with a UPI ID, with the balance it was made for", async () => {
      const o = await owner("studio@okbank");
      const inv = await invoice(o.ws, o.user);
      const pub = await loadPublicDocument((await findByToken(db, inv.token))!);
      expect(pub?.pdf.upiPay).toMatchObject({ upiId: "studio@okbank", amountMinor: 2360000n });
      expect(pub!.pdf.upiPay!.png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a"); // a real PNG
    });
    it("is left out with no UPI ID, or once the invoice is paid", async () => {
      const a = await owner();
      const invA = await invoice(a.ws, a.user);
      expect((await loadPublicDocument((await findByToken(db, invA.token))!))?.pdf.upiPay).toBeUndefined();
      const b = await owner("studio@okbank");
      const invB = await invoice(b.ws, b.user);
      await db.insert(schema.payments).values({ workspaceId: b.ws, documentId: invB.id, receiptNumber: "RCT-2026-9001", amountMinor: 2360000n, paidOn: "2026-12-10", method: "cash" });
      await setDocumentStatus(db, b.ws, invB.id, "paid");
      expect((await loadPublicDocument((await findByToken(db, invB.token))!))?.pdf.upiPay).toBeUndefined();
    });
    it("the QR encodes the exact balance link, and a different balance gives a different code", async () => {
      const l1 = upiPayLink({ upiId: "ab@okbank", payeeName: "X", amountMinor: 100n, note: "n" });
      const l2 = upiPayLink({ upiId: "ab@okbank", payeeName: "X", amountMinor: 200n, note: "n" });
      expect(l1).toContain("am=1.00");
      expect((await upiQrPng(l1)).equals(await upiQrPng(l2))).toBe(false);
    });
    it("the PDF renders with the QR block", async () => {
      registerPdfFonts();
      const o = await owner("studio@okbank");
      const inv = await invoice(o.ws, o.user);
      const pub = (await loadPublicDocument((await findByToken(db, inv.token))!))!;
      const withQr = await renderToBuffer(QuotationPdf({ data: pub.pdf }));
      const without = await renderToBuffer(QuotationPdf({ data: { ...pub.pdf, upiPay: undefined } }));
      expect(withQr.subarray(0, 4).toString()).toBe("%PDF");
      expect(withQr.length).toBeGreaterThan(without.length);
      const r = calculateQuote({ lines: [{ id: "1", quantity: "1", unitPrice: 100n }], discount: { kind: "none" }, tax: { kind: "none" } });
      expect(r.total).toBe(100n);
    });
  });

  describe("2. record a notice with a corrected amount", () => {
    it("records the amount the owner types, notes what the client said, and the balance follows", async () => {
      const o = await owner();
      const inv = await invoice(o.ws, o.user);
      const c = await claim(inv.token);
      expect(await recordClaim(db, o.ws, o.user, inv.id, c, "upi", "20000")).toMatchObject({ ok: true });
      const [p] = await listPayments(db, o.ws, inv.id);
      expect(p.amountMinor).toBe(2000000n);
      expect(p.note).toContain("client said ₹23,600.00");
      expect((await listClaims(db, o.ws, inv.id))[0].status).toBe("recorded");
      const [d] = await db.select({ status: schema.documents.status }).from(schema.documents).where(eq(schema.documents.id, inv.id));
      expect(d.status).toBe("sent"); // part paid, not Paid
    });
    it("a blank box records what the client said", async () => {
      const o = await owner();
      const inv = await invoice(o.ws, o.user);
      const c = await claim(inv.token);
      expect(await recordClaim(db, o.ws, o.user, inv.id, c, "upi", "  ")).toMatchObject({ ok: true });
      expect((await listPayments(db, o.ws, inv.id))[0].amountMinor).toBe(2360000n);
    });
    it("a bad, zero or too-large amount records nothing and the notice stays waiting", async () => {
      const o = await owner();
      const inv = await invoice(o.ws, o.user);
      const c = await claim(inv.token);
      for (const bad of ["abc", "0", "-5", "1,000", "99999999"]) {
        expect(await recordClaim(db, o.ws, o.user, inv.id, c, "upi", bad)).toMatchObject({ ok: false });
      }
      expect(await listPayments(db, o.ws, inv.id)).toHaveLength(0);
      expect((await listClaims(db, o.ws, inv.id))[0].status).toBe("pending");
      expect(await recordClaim(db, o.ws, o.user, inv.id, c, "upi", "23600")).toMatchObject({ ok: true });
    });
    it("the route passes the amount through, and refuses without a sign-in", async () => {
      const o = await owner();
      const inv = await invoice(o.ws, o.user);
      const c = await claim(inv.token);
      const req = (body: unknown) => new Request("https://app.example.com/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      sessionWorkspace = null;
      expect((await claimRoute(req({ action: "record" }), { params: Promise.resolve({ id: inv.id, claimId: c }) })).status).toBe(401);
      sessionWorkspace = o.ws;
      const bad = await claimRoute(req({ action: "record", amount: "abc" }), { params: Promise.resolve({ id: inv.id, claimId: c }) });
      expect(bad.status).toBe(409);
      expect((await bad.json()).error).toMatch(/numbers only/i);
      expect((await claimRoute(req({ action: "record", amount: "15000" }), { params: Promise.resolve({ id: inv.id, claimId: c }) })).status).toBe(200);
      expect((await listPayments(db, o.ws, inv.id))[0].amountMinor).toBe(1500000n);
    });
  });

  describe("3. the daily summary counts what is waiting", () => {
    it("a waiting notice and a flagged online payment appear, and stop once dealt with", async () => {
      const o = await owner();
      const inv = await invoice(o.ws, o.user);
      const c = await claim(inv.token, 100000n);
      const [gp] = await db.insert(schema.gatewayPayments).values({ workspaceId: o.ws, documentId: inv.id, linkId: `plink_${n}`, referenceId: `qc_${n}`, shortUrl: "https://rzp.io/i/x", amountMinor: 2360000n, status: "needs_review", note: "x" }).returning();
      const d = await buildDigest(db, o.ws, TODAY, "https://app.example.com");
      expect(d.waiting).toEqual({ paidNotices: 1, onlineReview: 1 });
      expect(digestIsEmpty({ ...d, currencies: [] })).toBe(false);
      const m = digestMessage(d);
      expect(m.text).toContain("1 client payment notice is waiting");
      expect(m.text).toContain("1 online payment needs your review");
      expect(m.html).toContain("WAITING FOR YOU");
      await recordClaim(db, o.ws, o.user, inv.id, c, "upi");
      await resolveGatewayPayment(db, o.ws, inv.id, gp.id);
      expect((await buildDigest(db, o.ws, TODAY, "https://app.example.com")).waiting).toEqual({ paidNotices: 0, onlineReview: 0 });
    });
    it("only counts this workspace's own", async () => {
      const a = await owner();
      const invA = await invoice(a.ws, a.user);
      await claim(invA.token);
      const b = await owner();
      expect((await buildDigest(db, b.ws, TODAY, "https://app.example.com")).waiting).toEqual({ paidNotices: 0, onlineReview: 0 });
    });
  });

  describe("4. resolving a flagged online payment", () => {
    async function flagged(o: { ws: string; user: string }, status: "needs_review" | "paid" = "needs_review") {
      const inv = await invoice(o.ws, o.user);
      const [gp] = await db.insert(schema.gatewayPayments).values({ workspaceId: o.ws, documentId: inv.id, linkId: `plink_r${Math.random()}`, referenceId: `qc_r${Math.random()}`, shortUrl: "https://rzp.io/i/x", amountMinor: 2360000n, status, note: "Check Razorpay." }).returning();
      return { inv, gp };
    }
    it("marks it dealt with once, never records money, and cannot touch an unflagged one", async () => {
      const o = await owner();
      const { inv, gp } = await flagged(o);
      expect(await resolveGatewayPayment(db, o.ws, inv.id, gp.id)).toBe("ok");
      expect(await listPayments(db, o.ws, inv.id)).toHaveLength(0);
      expect(await resolveGatewayPayment(db, o.ws, inv.id, gp.id)).toBe("not_flagged");
      const paid = await flagged(o, "paid");
      expect(await resolveGatewayPayment(db, o.ws, paid.inv.id, paid.gp.id)).toBe("not_flagged");
    });
    it("is workspace-scoped and checks the invoice too", async () => {
      const a = await owner();
      const { inv, gp } = await flagged(a);
      const b = await owner();
      expect(await resolveGatewayPayment(db, b.ws, inv.id, gp.id)).toBe("not_found");
      const other = await invoice(a.ws, a.user);
      expect(await resolveGatewayPayment(db, a.ws, other.id, gp.id)).toBe("not_found");
      expect((await db.select().from(schema.gatewayPayments).where(eq(schema.gatewayPayments.id, gp.id)))[0].status).toBe("needs_review");
    });
    it("the route needs a sign-in and answers 404/409 plainly", async () => {
      const o = await owner();
      const { inv, gp } = await flagged(o);
      const call = (i: string, p: string) => resolveRoute(new Request("https://app.example.com/x", { method: "POST" }), { params: Promise.resolve({ id: i, paymentId: p }) });
      sessionWorkspace = null;
      expect((await call(inv.id, gp.id)).status).toBe(401);
      sessionWorkspace = o.ws;
      expect((await call("nope", gp.id)).status).toBe(404);
      expect((await call(inv.id, gp.id)).status).toBe(200);
      expect((await call(inv.id, gp.id)).status).toBe(409);
    });
    it("the panel offers the button only on a flagged one, and says nothing is recorded by it", () => {
      const row = (status: "needs_review" | "paid" | "resolved") => ({ id: "1", status, amount: "₹23,600.00", startedOn: "28 Dec 2026", paymentId: null, note: "Check Razorpay." });
      const flaggedHtml = renderToStaticMarkup(createElement(OnlinePaymentsList, { invoiceId: "i", rows: [row("needs_review")] }));
      expect(flaggedHtml).toContain("I have dealt with this");
      expect(flaggedHtml).toContain("record it under Payments");
      const doneHtml = renderToStaticMarkup(createElement(OnlinePaymentsList, { invoiceId: "i", rows: [row("paid"), row("resolved")] }));
      expect(doneHtml).not.toContain("I have dealt with this");
      expect(doneHtml).toContain("Dealt with");
    });
  });

  describe("5. combined reminder tone follows lateness", () => {
    const base = { businessName: "Sample Studio", clientName: "Sample Retail", total: "₹1,00,000.00", replyTo: "b@a.example" };
    const item = (days: number) => ({ label: "INV-1", balance: "₹1.00", dueLabel: "1 Dec 2026", daysOverdue: days, url: "https://x.example/s/1" });
    it("friendly when nothing is late, a payment reminder when some are, firmer from 30 days, never a threat", () => {
      const friendly = combinedReminderMessage({ ...base, items: [item(0), item(0)] }).text;
      const some = combinedReminderMessage({ ...base, items: [item(5), item(0)] }).text;
      const firm = combinedReminderMessage({ ...base, items: [item(FIRM_AFTER_DAYS), item(2)] }).text;
      expect(friendly).toContain("This is a friendly reminder");
      expect(some).toContain("This is a payment reminder");
      expect(some).toContain("1 of them is past the due date");
      expect(firm).toContain("We have not yet received payment for 2 invoices");
      expect(firm).toContain(`the oldest by ${FIRM_AFTER_DAYS} days`);
      expect(firm).toContain("reply to let us know if something is holding it up");
      for (const t of [friendly, some, firm]) expect(t).not.toMatch(/legal|penalt|interest|fee|court|final|action will/i);
      expect(combinedReminderMessage({ ...base, items: [item(29), item(0), item(3)] }).text).toContain("2 of them are past");
    });
  });
});
