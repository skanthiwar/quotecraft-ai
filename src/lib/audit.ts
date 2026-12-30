import { asc, desc, eq, sql } from "drizzle-orm";
import { getDb, schema, type AppDb } from "@/db";
import type { AppSession } from "@/lib/auth/session";
import { logEvent } from "@/lib/log";

const { auditLog: t } = schema;

export type AuditAction =
  | "auth.sign_in"
  | "auth.sign_in_failed"
  | "auth.locked"
  | "auth.password_reset_requested"
  | "auth.password_reset"
  | "document.create"
  | "document.update"
  | "document.status"
  | "document.delete"
  | "client.create"
  | "client.update"
  | "client.delete"
  | "template.create"
  | "template.delete"
  | "profile.update"
  | "logo.update"
  | "logo.delete"
  | "signature.update"
  | "signature.delete"
  | "defaults.update"
  | "ai.draft"
  | "account.export"
  | "payment.record"
  | "payment.delete"
  | "expense.create"
  | "expense.update"
  | "expense.delete"
  | "expense.bill"
  | "expense.bill_remove"
  | "expense.recurring_create"
  | "expense.recurring_update"
  | "expense.recurring_delete"
  | "expense.recurring_add"
  | "expense.recurring_skip"
  | "team.invite"
  | "team.invite_cancel"
  | "team.join"
  | "team.role"
  | "team.remove"
  | "team.leave"
  | "team.ownership_offer"
  | "team.ownership_cancel"
  | "team.ownership_decline"
  | "team.ownership_accept"
  | "recurring.create"
  | "recurring.update"
  | "recurring.delete"
  | "recurring.run"
  | "billing.subscribe"
  | "billing.cancel"
  | "report.export"
  | "share.create"
  | "share.revoke"
  | "email.send"
  | "email.reminder"
  | "email.receipt"
  | "quotation.client_response"
  | "reminder.auto_on"
  | "reminder.auto_off"
  | "reminder.auto_run"
  | "invoice.send_scheduled"
  | "invoice.send_cancelled"
  | "invoice.send_run"
  | "digest.on"
  | "numbering.style"
  | "einvoice.on"
  | "einvoice.off"
  | "einvoice.record"
  | "einvoice.cancel"
  | "portal.create"
  | "portal.revoke"
  | "digest.off"
  | "reminder.client_on"
  | "reminder.client_off"
  | "payment.claim_received"
  | "payment.claim_recorded"
  | "payment.claim_dismissed"
  | "gateway.connect"
  | "gateway.enable"
  | "gateway.disable"
  | "gateway.disconnect"
  | "gateway.payment_recorded"
  | "gateway.payment_resolved"
  | "gateway.receipt_on"
  | "gateway.receipt_off";

export interface AuditEntry {
  workspaceId: string;
  userId: string | null;
  action: AuditAction;
  targetId?: string | null;
  /** Plain words for the owner to read, e.g. "Created quotation QT-2026-0007". No secrets, no document contents. */
  summary: string;
  ip?: string | null;
}

/**
 * Writes one audit row. Best effort: a failure here is logged and swallowed, because losing a log line
 * must never make someone's real action (saving a quotation) fail.
 */
export async function recordAudit(db: AppDb, entry: AuditEntry): Promise<void> {
  try {
    await db.insert(t).values({
      workspaceId: entry.workspaceId,
      userId: entry.userId,
      action: entry.action,
      targetId: entry.targetId ?? null,
      summary: entry.summary.slice(0, 300),
      ip: entry.ip ?? null,
    });
  } catch (e) {
    logEvent("error", "audit.write_failed", { action: entry.action, message: e instanceof Error ? e.message : String(e) });
  }
}

/** For API routes: records an action by the signed-in user. */
export function audit(session: AppSession, action: AuditAction, summary: string, targetId?: string | null): Promise<void> {
  return recordAudit(getDb(), { workspaceId: session.workspaceId, userId: session.user.id, action, summary, targetId });
}

/** For sign-in events: finds the user's workspace first. Does nothing if the user has none. */
export async function recordAuditForUser(
  db: AppDb,
  userId: string,
  action: AuditAction,
  summary: string,
  ip?: string | null,
): Promise<void> {
  try {
    // The workspace they own first (their own), then the oldest: a sign-in is recorded where the person's own account lives.
    const [m] = await db
      .select({ workspaceId: schema.workspaceMembers.workspaceId })
      .from(schema.workspaceMembers)
      .where(eq(schema.workspaceMembers.userId, userId))
      .orderBy(desc(sql`${schema.workspaceMembers.role} = 'owner'`), asc(schema.workspaceMembers.createdAt))
      .limit(1);
    if (m) await recordAudit(db, { workspaceId: m.workspaceId, userId, action, summary, ip });
  } catch (e) {
    logEvent("error", "audit.lookup_failed", { action, message: e instanceof Error ? e.message : String(e) });
  }
}

export interface AuditRow {
  id: string;
  action: string;
  summary: string;
  ip: string | null;
  createdAt: Date;
}

/** Newest first. Only this workspace's rows. */
export async function listAudit(db: AppDb, workspaceId: string, limit = 30): Promise<AuditRow[]> {
  return db
    .select({ id: t.id, action: t.action, summary: t.summary, ip: t.ip, createdAt: t.createdAt })
    .from(t)
    .where(eq(t.workspaceId, workspaceId))
    .orderBy(desc(t.createdAt))
    .limit(limit);
}

/** The caller's IP as the hosting platform reports it (first address of x-forwarded-for), or null. */
export function clientIp(headers: Headers): string | null {
  const first = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return first ? first.slice(0, 64) : null;
}
