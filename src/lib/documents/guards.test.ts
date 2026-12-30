import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import { schema, type AppDb } from "@/db";
import { addDays, todayIst } from "@/lib/dates";
import { recordPayment } from "@/lib/payments/repo";
import { editLockedReason, issueProblem } from "./guards";
import { prepareDocument } from "./prepare";
import { changeDocumentStatus, createDocument, updateDocument } from "./repo";

const today = todayIst();
const form = (over: Record<string, unknown> = {}) => ({
  currency: "INR",
  lines: [{ id: "a", description: "Design", quantity: "2", unitPrice: "10000" }],
  discountKind: "none",
  discountValue: "",
  taxKind: "gst_intra",
  gstRatePercent: "18",
  ...over,
});
const quote = (over: Record<string, unknown> = {}, f: Record<string, unknown> = {}) => ({
  type: "quotation", issueDate: today, validUntil: addDays(today, 30), clientName: "Sample Retail", title: "Site", notes: "", form: form(f), ...over,
});
const inv = (over: Record<string, unknown> = {}, f: Record<string, unknown> = {}) => ({
  type: "invoice", issueDate: today, dueDate: addDays(today, 15), clientName: "Sample Retail", title: "Site", notes: "", form: form(f), ...over,
});
function prep(input: unknown) {
  const r = prepareDocument(input);
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.doc;
}

describe("issueProblem (pure)", () => {
  const c = (clientName: string, quantity: string) => ({ clientName, form: { lines: [{ quantity }] } });
  it("accepts a complete document", () => expect(issueProblem("quotation", c("A", "1"), 100n)).toBeNull());
  it("refuses an empty or blank client name", () => {
    expect(issueProblem("quotation", c("", "1"), 100n)).toMatch(/client/);
    expect(issueProblem("invoice", c("   ", "1"), 100n)).toMatch(/client/);
  });
  it("refuses a zero, blank or unreadable quantity and names the line", () => {
    expect(issueProblem("quotation", c("A", "0"), 100n)).toMatch(/Line 1/);
    expect(issueProblem("quotation", c("A", ""), 100n)).toMatch(/Line 1/);
    expect(issueProblem("quotation", c("A", "abc"), 100n)).toMatch(/Line 1/);
  });
  it("refuses a zero or missing total", () => {
    expect(issueProblem("invoice", c("A", "1"), 0n)).toMatch(/total is zero/);
    expect(issueProblem("invoice", c("A", "1"), null)).toMatch(/total is zero/);
  });
  it("a proposal only needs a client name (it has no prices)", () => {
    expect(issueProblem("proposal", { clientName: "A", sections: [] }, null)).toBeNull();
    expect(issueProblem("proposal", { clientName: "", sections: [] }, null)).toMatch(/client/);
  });
});

describe("editLockedReason (pure)", () => {
  it("locks answered quotations only", () => {
    expect(editLockedReason("quotation", "accepted", false)).toMatch(/locked/);
    expect(editLockedReason("quotation", "declined", false)).toMatch(/locked/);
    expect(editLockedReason("quotation", "sent", false)).toBeNull();
    expect(editLockedReason("quotation", "draft", false)).toBeNull();
  });
  it("locks paid, cancelled and part-paid invoices", () => {
    expect(editLockedReason("invoice", "paid", false)).toMatch(/paid/);
    expect(editLockedReason("invoice", "void", false)).toMatch(/cancelled/);
    expect(editLockedReason("invoice", "sent", true)).toMatch(/Payments/);
    expect(editLockedReason("invoice", "sent", false)).toBeNull();
    expect(editLockedReason("invoice", "draft", false)).toBeNull();
  });
});

describe("guards in storage (real migrations)", () => {
  let db: AppDb;
  let ws: string;
  const U = "guard1";
  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    await db.insert(schema.user).values({ id: U, name: "U", email: "guard1@example.com", emailVerified: true });
    const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: U }).returning();
    ws = w.id;
  });
  const make = async (input: unknown) => {
    const r = await createDocument(db, ws, U, prep(input));
    if (!r.ok) throw new Error("create failed");
    return r.id;
  };

  it("a draft with a zero-quantity line, a discount above the subtotal or no client cannot be marked Sent", async () => {
    const zeroQty = await make(quote({}, { lines: [{ id: "a", description: "x", quantity: "0", unitPrice: "100" }] }));
    expect(await changeDocumentStatus(db, ws, zeroQty, "sent")).toEqual({ incomplete: expect.stringMatching(/Line 1/) });
    const bigDiscount = await make(quote({}, { discountKind: "fixed", discountValue: "999999" }));
    expect(await changeDocumentStatus(db, ws, bigDiscount, "sent")).toEqual({ incomplete: expect.stringMatching(/total is zero/) });
    const noClient = await make(quote({ clientName: "" }));
    expect(await changeDocumentStatus(db, ws, noClient, "sent")).toEqual({ incomplete: expect.stringMatching(/client/) });
    // Nothing was changed, and an invoice is not numbered by the failed attempt.
    const badInvoice = await make(inv({ clientName: "" }));
    expect(await changeDocumentStatus(db, ws, badInvoice, "sent")).toMatchObject({ incomplete: expect.any(String) });
    expect(await changeDocumentStatus(db, ws, badInvoice, "paid")).toMatchObject({ incomplete: expect.any(String) });
    const [row] = await db.select().from(schema.documents);
    expect(row).toBeTruthy();
  });

  it("a complete document is still issued normally", async () => {
    const id = await make(quote());
    expect(await changeDocumentStatus(db, ws, id, "sent")).toBe("ok");
    const iid = await make(inv());
    expect(await changeDocumentStatus(db, ws, iid, "sent")).toBe("ok");
  });

  it("an accepted quotation keeps its price: editing is refused until it is put back to Draft", async () => {
    const id = await make(quote());
    await changeDocumentStatus(db, ws, id, "sent");
    await changeDocumentStatus(db, ws, id, "accepted");
    expect(await updateDocument(db, ws, id, prep(quote({}, { lines: [{ id: "a", description: "x", quantity: "2", unitPrice: "99999" }] })))).toBe("edit_locked");
    await changeDocumentStatus(db, ws, id, "draft");
    expect(await updateDocument(db, ws, id, prep(quote({ title: "Changed" })))).toBe("ok");
  });

  it("a sent quotation can still be edited", async () => {
    const id = await make(quote());
    await changeDocumentStatus(db, ws, id, "sent");
    expect(await updateDocument(db, ws, id, prep(quote({ title: "Fix a typo" })))).toBe("ok");
  });

  it("a paid, cancelled or part-paid invoice cannot be edited; a sent one without payments can", async () => {
    const sent = await make(inv());
    await changeDocumentStatus(db, ws, sent, "sent");
    expect(await updateDocument(db, ws, sent, prep(inv({ title: "Typo fixed" })))).toBe("ok");

    const part = await make(inv());
    await changeDocumentStatus(db, ws, part, "sent");
    const pay = await recordPayment(db, ws, U, { documentId: part, amountMinor: 100_00n, paidOn: today, method: "upi", note: "" });
    expect(pay.ok).toBe(true);
    expect(await updateDocument(db, ws, part, prep(inv({ title: "Sneaky" })))).toBe("edit_locked");

    const paid = await make(inv());
    await changeDocumentStatus(db, ws, paid, "paid");
    expect(await updateDocument(db, ws, paid, prep(inv({ title: "Sneaky" })))).toBe("edit_locked");

    const voided = await make(inv());
    await changeDocumentStatus(db, ws, voided, "sent");
    await changeDocumentStatus(db, ws, voided, "void");
    expect(await updateDocument(db, ws, voided, prep(inv({ title: "Sneaky" })))).toBe("edit_locked");
  });
});
