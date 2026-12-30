import { asc, desc, eq, inArray } from "drizzle-orm";
import { schema, type AppDb } from "@/db";

export const EXPORT_FORMAT = "quotecraft-export-v1";

/**
 * Everything we hold about one account, as plain JSON the owner can keep. Scoped to ONE workspace (taken
 * from the session by the caller) and one user. Never includes password hashes, session tokens or other
 * people's data. Money is given in minor units (paise) as strings so no precision is lost.
 */
export async function exportAccountData(db: AppDb, workspaceId: string, userId: string) {
  const [account] = await db
    .select({ name: schema.user.name, email: schema.user.email, createdAt: schema.user.createdAt })
    .from(schema.user)
    .where(eq(schema.user.id, userId))
    .limit(1);
  const [profile] = await db.select().from(schema.businessProfiles).where(eq(schema.businessProfiles.workspaceId, workspaceId)).limit(1);
  const clients = await db.select().from(schema.clients).where(eq(schema.clients.workspaceId, workspaceId)).orderBy(asc(schema.clients.name));
  const documents = await db.select().from(schema.documents).where(eq(schema.documents.workspaceId, workspaceId)).orderBy(asc(schema.documents.createdAt));
  const templates = await db.select().from(schema.templates).where(eq(schema.templates.workspaceId, workspaceId)).orderBy(asc(schema.templates.createdAt));
  const paymentRows = await db
    .select({ receiptNumber: schema.payments.receiptNumber, documentId: schema.payments.documentId, amountMinor: schema.payments.amountMinor, paidOn: schema.payments.paidOn, method: schema.payments.method, note: schema.payments.note, createdAt: schema.payments.createdAt })
    .from(schema.payments)
    .where(eq(schema.payments.workspaceId, workspaceId))
    .orderBy(asc(schema.payments.paidOn));
  // The portal link's secret address is never exported, only whether it exists and how often it was opened.
  const portalRows = await db
    .select({ clientId: schema.clientPortals.clientId, active: schema.clientPortals.active, viewCount: schema.clientPortals.viewCount, firstViewedAt: schema.clientPortals.firstViewedAt, lastViewedAt: schema.clientPortals.lastViewedAt, createdAt: schema.clientPortals.createdAt })
    .from(schema.clientPortals)
    .where(eq(schema.clientPortals.workspaceId, workspaceId));
  const schedules = await db.select().from(schema.recurringInvoices).where(eq(schema.recurringInvoices.workspaceId, workspaceId)).orderBy(asc(schema.recurringInvoices.createdAt));
  const emailRows = await db
    .select({ documentId: schema.documentEmails.documentId, toEmail: schema.documentEmails.toEmail, status: schema.documentEmails.status, sentAt: schema.documentEmails.createdAt })
    .from(schema.documentEmails)
    .where(eq(schema.documentEmails.workspaceId, workspaceId))
    .orderBy(asc(schema.documentEmails.createdAt));
  const statementEmailRows = await db
    .select({ clientId: schema.statementShares.clientId, currency: schema.statementShares.currency, from: schema.statementShares.fromDate, to: schema.statementShares.toDate, toEmail: schema.statementEmails.toEmail, status: schema.statementEmails.status, sentAt: schema.statementEmails.createdAt })
    .from(schema.statementEmails)
    .innerJoin(schema.statementShares, eq(schema.statementShares.id, schema.statementEmails.shareId))
    .where(eq(schema.statementEmails.workspaceId, workspaceId))
    .orderBy(asc(schema.statementEmails.createdAt));
  const sendScheduleRows = await db.select().from(schema.sendSchedules).where(eq(schema.sendSchedules.workspaceId, workspaceId)).orderBy(asc(schema.sendSchedules.createdAt));
  const claimRows = await db.select().from(schema.paymentClaims).where(eq(schema.paymentClaims.workspaceId, workspaceId)).orderBy(asc(schema.paymentClaims.createdAt));
  const clientRuleRows = await db.select().from(schema.clientReminderRules).where(eq(schema.clientReminderRules.workspaceId, workspaceId));
  const [digestRow] = await db.select().from(schema.ownerDigests).where(eq(schema.ownerDigests.workspaceId, workspaceId)).limit(1);
  const [trialNoticeRow] = await db.select().from(schema.trialNotices).where(eq(schema.trialNotices.workspaceId, workspaceId)).limit(1);
  const [gatewayRow] = await db.select({ mode: schema.paymentGateways.mode, enabled: schema.paymentGateways.enabled, keyId: schema.paymentGateways.keyId }).from(schema.paymentGateways).where(eq(schema.paymentGateways.workspaceId, workspaceId)).limit(1);
  const gatewayPaymentRows = await db.select().from(schema.gatewayPayments).where(eq(schema.gatewayPayments.workspaceId, workspaceId)).orderBy(asc(schema.gatewayPayments.createdAt));
  const einvoiceRows = await db.select().from(schema.einvoiceRecords).where(eq(schema.einvoiceRecords.workspaceId, workspaceId)).orderBy(asc(schema.einvoiceRecords.createdAt));
  const expenseRows = await db.select().from(schema.expenses).where(eq(schema.expenses.workspaceId, workspaceId)).orderBy(asc(schema.expenses.spentOn));
  const billRows = await db
    .select({ expenseId: schema.expenseBills.expenseId, fileName: schema.expenseBills.fileName, mime: schema.expenseBills.mime, sizeBytes: schema.expenseBills.sizeBytes, uploadedAt: schema.expenseBills.uploadedAt })
    .from(schema.expenseBills)
    .where(eq(schema.expenseBills.workspaceId, workspaceId))
    .orderBy(asc(schema.expenseBills.uploadedAt));
  const recurringExpenseRows = await db.select().from(schema.recurringExpenses).where(eq(schema.recurringExpenses.workspaceId, workspaceId)).orderBy(asc(schema.recurringExpenses.createdAt));
  const handoverRows = await db
    .select({ status: schema.ownershipTransfers.status, createdAt: schema.ownershipTransfers.createdAt, expiresAt: schema.ownershipTransfers.expiresAt, resolvedAt: schema.ownershipTransfers.resolvedAt, fromUserId: schema.ownershipTransfers.fromUserId, toUserId: schema.ownershipTransfers.toUserId })
    .from(schema.ownershipTransfers)
    .where(eq(schema.ownershipTransfers.workspaceId, workspaceId))
    .orderBy(asc(schema.ownershipTransfers.createdAt));
  const handoverIds = [...new Set(handoverRows.flatMap((h) => [h.fromUserId, h.toUserId]))];
  const handoverNames = new Map((handoverIds.length ? await db.select({ id: schema.user.id, name: schema.user.name }).from(schema.user).where(inArray(schema.user.id, handoverIds)) : []).map((r) => [r.id, r.name] as const));
  const nameOf = (id: string) => handoverNames.get(id) ?? "Unknown";
  const memberRows = await db
    .select({ name: schema.user.name, email: schema.user.email, role: schema.workspaceMembers.role, joinedAt: schema.workspaceMembers.createdAt })
    .from(schema.workspaceMembers)
    .innerJoin(schema.user, eq(schema.user.id, schema.workspaceMembers.userId))
    .where(eq(schema.workspaceMembers.workspaceId, workspaceId))
    .orderBy(asc(schema.workspaceMembers.createdAt));
  const reminderRows = await db.select().from(schema.reminderSchedules).where(eq(schema.reminderSchedules.workspaceId, workspaceId)).orderBy(asc(schema.reminderSchedules.createdAt));
  const activity = await db
    .select({ action: schema.auditLog.action, summary: schema.auditLog.summary, at: schema.auditLog.createdAt })
    .from(schema.auditLog)
    .where(eq(schema.auditLog.workspaceId, workspaceId))
    .orderBy(desc(schema.auditLog.createdAt))
    .limit(1000);

  const { workspaceId: _w, logoData, logoMime, logoUpdatedAt: _l, signatureData, signatureMime, signatureUpdatedAt: _s, ...business } = profile ?? ({} as Partial<typeof schema.businessProfiles.$inferSelect>);
  void _w;
  void _l;
  void _s;

  return {
    format: EXPORT_FORMAT,
    exportedAt: new Date().toISOString(),
    account,
    businessProfile: profile
      ? { ...business, logo: logoData ? { mime: logoMime, base64: Buffer.from(logoData).toString("base64") } : null, signature: signatureData ? { mime: signatureMime, base64: Buffer.from(signatureData).toString("base64") } : null }
      : null,
    clients: clients.map(({ workspaceId: _c, ...c }) => (void _c, c)),
    documents: documents.map(({ workspaceId: _d, createdByUserId: _u, totalMinor, ...d }) => (void _d, void _u, { ...d, totalMinor: totalMinor === null ? null : totalMinor.toString() })),
    payments: paymentRows.map((r) => ({ ...r, amountMinor: r.amountMinor.toString() })),
    documentEmails: emailRows,
    statementEmails: statementEmailRows,
    clientPortals: portalRows,
    sendSchedules: sendScheduleRows.map(({ workspaceId: _x, ...x }) => (void _x, x)),
    paymentClaims: claimRows.map(({ workspaceId: _x, ...x }) => (void _x, { ...x, amountMinor: x.amountMinor.toString() })),
    clientReminderRules: clientRuleRows.map(({ workspaceId: _x, ...x }) => (void _x, x)),
    ownerDigest: digestRow ? { enabled: digestRow.enabled, lastSentOn: digestRow.lastSentOn } : null,
    trialNotice: trialNoticeRow ? { sentOn: trialNoticeRow.sentOn, trialEndsOn: trialNoticeRow.trialEndsOn } : null,
    // The Razorpay keys and webhook secret are never part of an export.
    onlinePayments: gatewayRow ? { provider: "razorpay", mode: gatewayRow.mode, enabled: gatewayRow.enabled, keyId: gatewayRow.keyId } : null,
    gatewayPayments: gatewayPaymentRows.map(({ workspaceId: _g, shortUrl: _u, ...x }) => (void _g, void _u, { ...x, amountMinor: x.amountMinor.toString() })),
    expenses: expenseRows.map(({ workspaceId: _x, createdByUserId: _u, amountMinor, gstMinor, originalMinor, ...x }) => (void _x, void _u, { ...x, amountMinor: amountMinor.toString(), gstMinor: gstMinor.toString(), originalMinor: originalMinor === null ? null : originalMinor.toString() })),
    // Bills are listed (name, type, size) but their bytes are not in this file: download them from each expense.
    expenseBills: billRows,
    recurringExpenses: recurringExpenseRows.map(({ workspaceId: _x, createdByUserId: _u, amountMinor, gstMinor, ...x }) => (void _x, void _u, { ...x, amountMinor: amountMinor.toString(), gstMinor: gstMinor.toString() })),
    einvoiceRecords: einvoiceRows.map(({ workspaceId: _w, enteredBy: _e, ...x }) => (void _w, void _e, x)),
    team: memberRows,
    // Who offered the workspace to whom (names, never ids).
    ownershipOffers: handoverRows.map((h) => ({ status: h.status, offeredAt: h.createdAt, expiresAt: h.expiresAt, resolvedAt: h.resolvedAt, from: nameOf(h.fromUserId), to: nameOf(h.toUserId) })),
    reminderSchedules: reminderRows.map(({ workspaceId: _s, ...x }) => (void _s, x)),
    recurringInvoices: schedules.map(({ workspaceId: _r, ...s }) => (void _r, s)),
    templates: templates.map(({ workspaceId: _t, createdByUserId: _u, ...t }) => (void _t, void _u, t)),
    activity,
  };
}
