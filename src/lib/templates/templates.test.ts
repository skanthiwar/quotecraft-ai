import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import { schema, type AppDb } from "@/db";
import { prepareDocument } from "@/lib/documents/prepare";
import { createDocument } from "@/lib/documents/repo";
import { computeQuoteForm } from "@/lib/quotation/compute-form";
import { BUILTIN_PROPOSALS, BUILTIN_QUOTATIONS, BUILTIN_TEMPLATES } from "./builtin";
import { createTemplateFromDocument, deleteTemplate, listTemplates, resolveTemplate } from "./repo";
import { MAX_TEMPLATES_PER_WORKSPACE, proposalTemplateContent, quotationTemplateContent } from "./schemas";

const quotation = {
  type: "quotation",
  clientName: "Sample Retail",
  title: "Website",
  notes: "Net 15",
  issueDate: "2026-03-01",
  validUntil: "2026-03-31",
  form: {
    currency: "INR",
    lines: [{ id: "a", description: "Design", quantity: "1", unitPrice: "45000" }],
    discountKind: "none",
    discountValue: "",
    taxKind: "gst_intra",
    gstRatePercent: "18",
  },
};
const proposal = { type: "proposal", clientName: "Acme", title: "Redesign", sections: [{ id: "s1", heading: "Intro", body: "Hello" }] };

describe("starter templates", () => {
  it("have unique ids and are valid documents once a client is added", () => {
    expect(new Set(BUILTIN_TEMPLATES.map((t) => t.id)).size).toBe(BUILTIN_TEMPLATES.length);
    for (const t of BUILTIN_QUOTATIONS) {
      expect(quotationTemplateContent.safeParse(t.content).success, t.id).toBe(true);
      // They must save as drafts: blank rates are allowed.
      const r = prepareDocument({ type: "quotation", clientName: "", ...t.content });
      expect(r.ok, t.id).toBe(true);
    }
    for (const t of BUILTIN_PROPOSALS) {
      expect(proposalTemplateContent.safeParse(t.content).success, t.id).toBe(true);
      expect(prepareDocument({ type: "proposal", clientName: "", ...t.content }).ok, t.id).toBe(true);
    }
  });

  it("contain no invented prices", () => {
    for (const t of BUILTIN_QUOTATIONS) {
      expect(t.content.form.lines.every((l) => l.unitPrice === ""), t.id).toBe(true);
    }
  });

  it("proposal sections start empty and each has its own example for the empty box", () => {
    const seen = new Set<string>();
    for (const t of BUILTIN_PROPOSALS) {
      const hints = t.placeholders.sections ?? {};
      expect(t.content.sections.length, t.id).toBeGreaterThanOrEqual(8);
      for (const sec of t.content.sections) {
        expect(sec.body, `${t.id}/${sec.heading}`).toBe(""); // nothing prewritten, so nothing can print by accident
        const hint = hints[sec.id];
        expect(hint, `${t.id}/${sec.heading} needs an example`).toBeTruthy();
        expect(hint, `${t.id}/${sec.heading}`).toMatch(/e\.g\./); // clearly an example, not content
        expect(seen.has(hint), `duplicate example: ${hint}`).toBe(false); // every template reads differently
        seen.add(hint);
      }
      expect(Object.keys(hints).sort()).toEqual(t.content.sections.map((x) => x.id).sort()); // no stray hints
    }
  });

  it("quotation templates give examples for the title and notes, and start with them empty", () => {
    for (const t of BUILTIN_QUOTATIONS) {
      expect(t.placeholders.title, t.id).toMatch(/^e\.g\./);
      expect(t.placeholders.notes, t.id).toMatch(/^e\.g\./);
      expect(t.content.title, t.id).toBe("");
      expect(t.content.notes, t.id).toBe("");
    }
  });

  it("never put commercial terms or instructions to the user into text that prints", () => {
    for (const t of BUILTIN_PROPOSALS) {
      for (const sec of t.content.sections) {
        // Payment terms are the user's to write: left empty so they do not print until filled in.
        if (/payment terms/i.test(sec.heading)) expect(sec.body, `${t.id}/${sec.heading}`).toBe("");
        // A body that tells the user what to type would print on the client's PDF if forgotten.
        expect(sec.body, `${t.id}/${sec.heading}`).not.toMatch(/^\s*(add|state|describe|explain|list|summari[sz]e|fill|enter|insert|write)\b/i);
        expect(sec.body, `${t.id}/${sec.heading}`).not.toMatch(/\[[^\]]*\]/); // no [placeholders]
      }
    }
    for (const t of BUILTIN_QUOTATIONS) {
      expect(t.content.notes, t.id).toBe(""); // notes would carry invented terms
      expect(t.content.form.lines.every((l) => l.quantity !== "0"), t.id).toBe(true); // no stray zero rows
    }
  });

  it("start at zero totals until rates are entered", () => {
    const form = BUILTIN_QUOTATIONS[0].content.form;
    const out = computeQuoteForm(form);
    // Blank rates are not an error while drafting, and they total nothing.
    expect(out.ok ? out.result.total : 0n).toBe(0n);
  });
});

describe("template storage (real migrations, in-memory Postgres)", () => {
  let db: AppDb;
  const ws: string[] = [];
  const users: string[] = [];

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    db = pg as unknown as AppDb;
    for (let i = 0; i < 2; i++) {
      await db.insert(schema.user).values({ id: `t${i}`, name: "U", email: `t${i}@example.com`, emailVerified: true });
      const [w] = await db.insert(schema.workspaces).values({ name: "W", ownerUserId: `t${i}` }).returning();
      ws.push(w.id);
      users.push(`t${i}`);
    }
  });

  const makeDoc = async (w: number, input: unknown) => {
    const prepared = prepareDocument(input);
    if (!prepared.ok) throw new Error("bad doc");
    const r = await createDocument(db, ws[w], users[w], prepared.doc);
    if (!r.ok) throw new Error("create failed");
    return r.id;
  };

  it("copies a saved quotation without its client or dates", async () => {
    const docId = await makeDoc(0, quotation);
    const r = await createTemplateFromDocument(db, ws[0], users[0], { documentId: docId, name: "My site", description: "" });
    if (!r.ok) throw new Error("expected ok");
    const tpl = await resolveTemplate(db, ws[0], "quotation", r.id);
    expect(tpl?.content.title).toBe("Website");
    expect(tpl?.content.form.lines[0].unitPrice).toBe("45000");
    expect(JSON.stringify(tpl?.content)).not.toMatch(/Sample Retail|issueDate|validUntil/);
  });

  it("copies a proposal's sections", async () => {
    const docId = await makeDoc(0, proposal);
    const r = await createTemplateFromDocument(db, ws[0], users[0], { documentId: docId, name: "Redesign", description: "d" });
    if (!r.ok) throw new Error("expected ok");
    const tpl = await resolveTemplate(db, ws[0], "proposal", r.id);
    expect(tpl?.content.sections).toHaveLength(1);
    expect(JSON.stringify(tpl?.content)).not.toContain("Acme");
  });

  it("is isolated per workspace: cannot template, read or delete someone else's", async () => {
    const docId = await makeDoc(0, quotation);
    expect(await createTemplateFromDocument(db, ws[1], users[1], { documentId: docId, name: "x", description: "" })).toEqual({ ok: false, reason: "not_found" });
    const mine = await createTemplateFromDocument(db, ws[0], users[0], { documentId: docId, name: "Mine", description: "" });
    if (!mine.ok) throw new Error("expected ok");
    expect(await resolveTemplate(db, ws[1], "quotation", mine.id)).toBeNull();
    expect(await deleteTemplate(db, ws[1], mine.id)).toBe(false);
    expect((await listTemplates(db, ws[1])).length).toBe(0);
    expect(await deleteTemplate(db, ws[0], mine.id)).toBe(true);
  });

  it("does not resolve a template as the wrong type, and resolves starters", async () => {
    const docId = await makeDoc(0, quotation);
    const r = await createTemplateFromDocument(db, ws[0], users[0], { documentId: docId, name: "Q", description: "" });
    if (!r.ok) throw new Error("expected ok");
    expect(await resolveTemplate(db, ws[0], "proposal", r.id)).toBeNull();
    expect(await resolveTemplate(db, ws[0], "quotation", "builtin:quote-website")).not.toBeNull();
    expect(await resolveTemplate(db, ws[0], "proposal", "builtin:quote-website")).toBeNull();
    expect(await resolveTemplate(db, ws[0], "quotation", "builtin:nope")).toBeNull();
    expect(await resolveTemplate(db, ws[0], "quotation", "not-a-uuid-and-not-builtin")).toBeNull();
  });

  it("stops at the per-workspace limit", async () => {
    const docId = await makeDoc(1, quotation);
    for (let i = 0; i < MAX_TEMPLATES_PER_WORKSPACE; i++) {
      const r = await createTemplateFromDocument(db, ws[1], users[1], { documentId: docId, name: `T${i}`, description: "" });
      expect(r.ok).toBe(true);
    }
    expect(await createTemplateFromDocument(db, ws[1], users[1], { documentId: docId, name: "one more", description: "" })).toEqual({ ok: false, reason: "limit" });
  });
});
