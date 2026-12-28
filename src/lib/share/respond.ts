import { and, desc, eq } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { addDays, todayIst } from "@/lib/dates";
import { quotationContentSchema } from "@/lib/documents/schemas";
import { TOKEN_FORMAT } from "./repo";

const { shareLinks: s, documents: d, documentResponses: r } = schema;

export type ResponseAction = "accepted" | "declined";

export interface ClientAnswer {
  action: ResponseAction;
  name: string;
  note: string;
  ip: string | null;
  userAgent: string | null;
}

export type AnswerFailure =
  /** Unknown or turned-off link, or the quotation is no longer open to the public (a draft). */
  | "not_found"
  | "not_quotation"
  /** The visitor is signed in as the owner of this quotation. */
  | "owner"
  /** Already accepted or declined: only the owner can reopen it. */
  | "answered"
  | "not_open"
  | "expired";

export type AnswerResult =
  | { ok: true; action: ResponseAction; at: Date; quote: { workspaceId: string; id: string; number: string | null; title: string; clientName: string; totalMinor: bigint | null; currency: string | null } }
  | { ok: false; reason: AnswerFailure; answered?: ResponseAction };

/** The day a quotation stops being open to answers: its valid-until date, or 30 days after it was issued when none was ever set. */
export function quotationExpiry(content: unknown, createdAt: Date): string | null {
  const parsed = quotationContentSchema.safeParse(content);
  if (!parsed.success) return null;
  const c = parsed.data;
  return c.validUntil === undefined ? addDays(c.issueDate ?? todayIst(createdAt), 30) : c.validUntil;
}

/**
 * Records a client's answer to a quotation they opened from its private link. One transaction: the quotation row is
 * locked, it must still be Sent (so two answers at once, or an answer after the owner changed their mind, cannot both
 * win), it must not be past its valid-until date, and the status change and the record are saved together. The
 * link is the only thing the client proves, so everything else is read here from the database. The owner's own signed-in
 * visit is refused (`ownWorkspaceId`), so previewing the link can never answer for a client.
 * The status change deliberately leaves `updated_at` alone: it is the quotation's CONTENT date, used to warn the owner
 * if the quotation was edited after it was accepted.
 */
export async function answerQuotation(db: AppDb, token: string, answer: ClientAnswer, ownWorkspaceId: string | null, today = todayIst()): Promise<AnswerResult> {
  if (!TOKEN_FORMAT.test(token)) return { ok: false, reason: "not_found" };
  return db.transaction(async (tx) => {
    const [link] = await tx.select({ workspaceId: s.workspaceId, documentId: s.documentId }).from(s).where(and(eq(s.token, token), eq(s.active, true))).limit(1);
    if (!link) return { ok: false, reason: "not_found" } as const;
    const [doc] = await tx
      .select({ id: d.id, type: d.type, number: d.number, status: d.status, title: d.title, clientName: d.clientName, totalMinor: d.totalMinor, currency: d.currency, content: d.content, createdAt: d.createdAt, updatedAt: d.updatedAt })
      .from(d)
      .where(and(eq(d.id, link.documentId), eq(d.workspaceId, link.workspaceId)))
      .for("update")
      .limit(1);
    if (!doc || doc.status === "draft" || doc.status === "void") return { ok: false, reason: "not_found" } as const;
    if (doc.type !== "quotation") return { ok: false, reason: "not_quotation" } as const;
    if (ownWorkspaceId && ownWorkspaceId === link.workspaceId) return { ok: false, reason: "owner" } as const;
    if (doc.status === "accepted" || doc.status === "rejected") return { ok: false, reason: "answered", answered: doc.status === "accepted" ? "accepted" : "declined" } as const;
    if (doc.status !== "sent") return { ok: false, reason: "not_open" } as const;
    const expiry = quotationExpiry(doc.content, doc.createdAt);
    if (expiry && expiry < today) return { ok: false, reason: "expired" } as const;

    const now = new Date();
    await tx.update(d).set({ status: answer.action === "accepted" ? "accepted" : "rejected", statusChangedAt: now }).where(eq(d.id, doc.id));
    await tx.insert(r).values({
      workspaceId: link.workspaceId,
      documentId: doc.id,
      action: answer.action,
      responderName: answer.name,
      note: answer.note,
      totalMinor: doc.totalMinor,
      currency: doc.currency,
      documentUpdatedAt: doc.updatedAt,
      ip: answer.ip,
      userAgent: answer.userAgent,
      createdAt: now,
    });
    return { ok: true, action: answer.action, at: now, quote: { workspaceId: link.workspaceId, id: doc.id, number: doc.number, title: doc.title, clientName: doc.clientName, totalMinor: doc.totalMinor, currency: doc.currency } } as const;
  });
}

export interface StoredResponse {
  action: ResponseAction;
  responderName: string;
  note: string;
  totalMinor: bigint | null;
  currency: string | null;
  documentUpdatedAt: Date;
  ip: string | null;
  createdAt: Date;
}

/** The answers given to one document, newest first. RULE: workspace-scoped. */
export async function listResponses(db: AppDb, workspaceId: string, documentId: string, limit = 5): Promise<StoredResponse[]> {
  return db
    .select({ action: r.action, responderName: r.responderName, note: r.note, totalMinor: r.totalMinor, currency: r.currency, documentUpdatedAt: r.documentUpdatedAt, ip: r.ip, createdAt: r.createdAt })
    .from(r)
    .where(and(eq(r.workspaceId, workspaceId), eq(r.documentId, documentId)))
    .orderBy(desc(r.createdAt))
    .limit(limit);
}
