import { and, count, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { schema, type AppDb } from "@/db";
import type { TemplateType } from "@/db/schema/documents";
import { getDocument } from "@/lib/documents/repo";
import { proposalContentSchema, quotationContentSchema } from "@/lib/documents/schemas";
import { getBuiltinTemplate, type Placeholders } from "./builtin";
import { MAX_TEMPLATES_PER_WORKSPACE, proposalTemplateContent, quotationTemplateContent } from "./schemas";

const { templates: t } = schema;

export interface TemplateSummary {
  id: string;
  type: TemplateType;
  name: string;
  description: string;
  createdAt: Date;
}

// RULE: every query filters by workspace_id.

export async function listTemplates(db: AppDb, workspaceId: string): Promise<TemplateSummary[]> {
  return db
    .select({
      id: t.id,
      type: t.type,
      name: t.name,
      description: t.description,
      createdAt: t.createdAt,
    })
    .from(t)
    .where(eq(t.workspaceId, workspaceId))
    .orderBy(desc(t.createdAt))
    .limit(MAX_TEMPLATES_PER_WORKSPACE);
}

/**
 * Saves a template from one of the workspace's own saved documents. The server copies the STORED
 * document (never anything the browser sends), minus the client and dates.
 */
export async function createTemplateFromDocument(
  db: AppDb,
  workspaceId: string,
  userId: string,
  input: { documentId: string; name: string; description: string },
): Promise<{ ok: true; id: string } | { ok: false; reason: "not_found" | "limit" | "invalid" }> {
  const [{ n }] = await db.select({ n: count() }).from(t).where(eq(t.workspaceId, workspaceId));
  if (n >= MAX_TEMPLATES_PER_WORKSPACE) return { ok: false, reason: "limit" };

  const [row] = await db
    .select({ type: schema.documents.type })
    .from(schema.documents)
    .where(and(eq(schema.documents.id, input.documentId), eq(schema.documents.workspaceId, workspaceId)))
    .limit(1);
  if (!row || row.type === "invoice" || row.type === "credit_note") return { ok: false, reason: "not_found" }; // only quotations and proposals can be templates
  const kind: TemplateType = row.type;
  const doc = await getDocument(db, workspaceId, input.documentId, kind);
  if (!doc) return { ok: false, reason: "not_found" };

  const parsed =
    kind === "quotation"
      ? quotationContentSchema.safeParse(doc.content)
      : proposalContentSchema.safeParse(doc.content);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  const content =
    kind === "quotation"
      ? quotationTemplateContent.parse(parsed.data)
      : proposalTemplateContent.parse(parsed.data);

  const [created] = await db
    .insert(t)
    .values({ workspaceId, createdByUserId: userId, type: kind, name: input.name, description: input.description, content })
    .returning({ id: t.id });
  return { ok: true, id: created.id };
}

export async function deleteTemplate(db: AppDb, workspaceId: string, id: string): Promise<boolean> {
  const rows = await db
    .delete(t)
    .where(and(eq(t.id, id), eq(t.workspaceId, workspaceId)))
    .returning({ id: t.id });
  return rows.length > 0;
}

/**
 * Resolves `?template=` for the new-document pages: either a built-in ("builtin:…") or a template of
 * THIS workspace (uuid). Returns validated content, or null if unknown, someone else's, or malformed.
 */
export async function resolveTemplate(
  db: AppDb,
  workspaceId: string,
  type: "quotation",
  ref: string,
): Promise<{ name: string; content: import("./schemas").QuotationTemplateContent; placeholders: Placeholders } | null>;
export async function resolveTemplate(
  db: AppDb,
  workspaceId: string,
  type: "proposal",
  ref: string,
): Promise<{ name: string; content: import("./schemas").ProposalTemplateContent; placeholders: Placeholders } | null>;
export async function resolveTemplate(db: AppDb, workspaceId: string, type: TemplateType, ref: string) {
  const schemaFor = type === "quotation" ? quotationTemplateContent : proposalTemplateContent;
  if (ref.startsWith("builtin:")) {
    const b = getBuiltinTemplate(type, ref);
    const parsed = b ? schemaFor.safeParse(b.content) : null;
    return b && parsed?.success ? { name: b.name, content: parsed.data, placeholders: b.placeholders } : null;
  }
  // The id comes from the URL: anything that is not a UUID is simply "not found" (Postgres would throw).
  if (!z.uuid().safeParse(ref).success) return null;
  const [row] = await db
    .select({ name: t.name, content: t.content })
    .from(t)
    .where(and(eq(t.id, ref), eq(t.workspaceId, workspaceId), eq(t.type, type)))
    .limit(1);
  const parsed = row ? schemaFor.safeParse(row.content) : null;
  return row && parsed?.success ? { name: row.name, content: parsed.data, placeholders: {} as Placeholders } : null;
}
