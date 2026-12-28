import { and, desc, eq, gte, isNull, lt, or, sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { addDays, formatIsoDate, todayIst } from "@/lib/dates";
import { logEvent } from "@/lib/log";
import { formatMoney } from "@/lib/money";
import { unpaidInvoices } from "@/lib/reports/overdue";
import { digestIsEmpty, digestMessage, type DigestCurrency, type DigestData, type DigestLine } from "./owner-digest-email";
import { emailConfigured, FAILURE_MESSAGES, sendDocumentMail } from "./send-document";

const { paymentClaims: pc, gatewayPayments: gp, ownerDigests: o, documents: d, payments: p, documentEmails: e, documentResponses: r, sendSchedules: s } = schema;

/** How many of the most overdue invoices the summary names; the rest are counted in the total. */
const TOP = 5;
/** Invoices due within this many days are listed as "due soon". */
const SOON_DAYS = 3;
/** The most owners one daily run will email; keeps the job well inside its time limit. */
const MAX_PER_RUN = 200;

export interface DigestSetting {
  enabled: boolean;
  lastSentOn: string | null;
}

export async function getDigestSetting(db: AppDb, workspaceId: string): Promise<DigestSetting> {
  const [row] = await db.select({ enabled: o.enabled, lastSentOn: o.lastSentOn }).from(o).where(eq(o.workspaceId, workspaceId)).limit(1);
  return row ?? { enabled: false, lastSentOn: null };
}

export type DigestSwitchResult = { ok: true } | { ok: false; reason: "not_configured"; message: string };

/** Switches the owner's morning summary on or off. Turning it on never sends anything at once. RULE: workspace-scoped. */
export async function setDigestEnabled(db: AppDb, workspaceId: string, userId: string, enabled: boolean, baseUrl: string): Promise<DigestSwitchResult> {
  if (enabled && !emailConfigured()) return { ok: false, reason: "not_configured", message: FAILURE_MESSAGES.not_configured };
  await db
    .insert(o)
    .values({ workspaceId, userId, enabled, baseUrl })
    .onConflictDoUpdate({ target: o.workspaceId, set: { userId, enabled, baseUrl, updatedAt: new Date() } });
  return { ok: true };
}

/** The start of an India calendar day as an instant, so "yesterday" means yesterday in India whatever the server's clock. */
const istStart = (iso: string) => new Date(`${iso}T00:00:00+05:30`);

const line = (x: { number: string; clientName: string; balanceMinor: bigint }, currency: string, detail: string): DigestLine => ({
  number: x.number || "No number",
  client: x.clientName,
  amount: formatMoney(x.balanceMinor, currency),
  detail,
});

/**
 * What changed for one business, worked out from SAVED records and added up by the server. `today` is the India date the
 * summary is for; "yesterday" is the day before it. Currencies are never added together. RULE: workspace-scoped.
 */
export async function buildDigest(db: AppDb, workspaceId: string, today: string, baseUrl: string): Promise<DigestData> {
  const yesterday = addDays(today, -1);
  const from = istStart(yesterday);
  const to = istStart(today);

  const unpaid = await unpaidInvoices(db, workspaceId, today);
  const byCurrency = new Map<string, DigestCurrency>();
  const slot = (currency: string): DigestCurrency => {
    let c = byCurrency.get(currency);
    if (!c) byCurrency.set(currency, (c = { currency, overdueCount: 0, overdueTotal: formatMoney(0n, currency), outstandingTotal: formatMoney(0n, currency), topOverdue: [], newlyOverdue: [], dueSoon: [], dueSoonTotal: formatMoney(0n, currency), paymentsCount: 0, paymentsTotal: formatMoney(0n, currency) }));
    return c;
  };
  for (const b of unpaid.currencies) {
    const c = slot(b.currency);
    c.overdueCount = b.overdueCount;
    c.overdueTotal = formatMoney(b.overdue, b.currency);
    c.outstandingTotal = formatMoney(b.outstanding, b.currency);
    c.topOverdue = b.rows.filter((x) => x.overdue).slice(0, TOP).map((x) => line(x, b.currency, `${x.daysOverdue} day${x.daysOverdue === 1 ? "" : "s"} overdue`));
    c.newlyOverdue = b.rows.filter((x) => x.overdue && x.daysOverdue === 1).map((x) => line(x, b.currency, "due yesterday"));
    const soon = b.rows.filter((x) => !x.overdue && x.dueInDays !== null && x.dueInDays <= SOON_DAYS);
    c.dueSoon = soon.map((x) => line(x, b.currency, x.dueInDays === 0 ? "due today" : `due ${formatIsoDate(x.dueDate as string)}`));
    c.dueSoonTotal = formatMoney(soon.reduce((n, x) => n + x.balanceMinor, 0n), b.currency);
  }

  // Payments the owner recorded as received yesterday (by the date of the payment).
  const paid = await db
    .select({ currency: d.currency, count: sql<number>`count(*)::int`, total: sql<string>`coalesce(sum(${p.amountMinor}), 0)::text` })
    .from(p)
    .innerJoin(d, eq(d.id, p.documentId))
    .where(and(eq(p.workspaceId, workspaceId), eq(p.paidOn, yesterday)))
    .groupBy(d.currency);
  for (const x of paid) {
    if (!x.currency) continue;
    const c = slot(x.currency);
    c.paymentsCount = x.count;
    c.paymentsTotal = formatMoney(BigInt(x.total), x.currency);
  }

  const emailRows = await db
    .select({ status: e.status, count: sql<number>`count(distinct coalesce(${e.emailGroup}, ${e.id}))::int` })
    .from(e)
    .where(and(eq(e.workspaceId, workspaceId), gte(e.createdAt, from), lt(e.createdAt, to)))
    .groupBy(e.status);
  const emailsSent = emailRows.find((x) => x.status === "sent")?.count ?? 0;
  const emailsFailed = emailRows.find((x) => x.status === "failed")?.count ?? 0;

  const problems = await db
    .select({ number: d.number, note: s.note })
    .from(s)
    .innerJoin(d, eq(d.id, s.documentId))
    .where(and(eq(s.workspaceId, workspaceId), eq(s.status, "failed"), eq(s.sendDate, yesterday)));

  const answers = await db
    .select({ number: d.number, client: d.clientName, action: r.action, total: r.totalMinor, currency: r.currency })
    .from(r)
    .innerJoin(d, eq(d.id, r.documentId))
    .where(and(eq(r.workspaceId, workspaceId), gte(r.createdAt, from), lt(r.createdAt, to)))
    .orderBy(desc(r.createdAt))
    .limit(10);

  const [notices] = await db.select({ n: sql<number>`count(*)::int` }).from(pc).where(and(eq(pc.workspaceId, workspaceId), eq(pc.status, "pending")));
  const [review] = await db.select({ n: sql<number>`count(*)::int` }).from(gp).where(and(eq(gp.workspaceId, workspaceId), eq(gp.status, "needs_review")));

  return {
    dayLabel: formatIsoDate(today),
    currencies: [...byCurrency.values()].sort((a, b) => (a.currency === "INR" ? -1 : b.currency === "INR" ? 1 : a.currency.localeCompare(b.currency))),
    emailsSent,
    emailsFailed,
    waiting: { paidNotices: notices?.n ?? 0, onlineReview: review?.n ?? 0 },
    scheduledProblems: problems.map((x) => ({ number: x.number ?? "No number", note: x.note ?? "" })),
    answers: answers.map((x) => ({ number: x.number ?? "No number", client: x.client, action: x.action, amount: x.total !== null && x.currency ? formatMoney(x.total, x.currency) : "" })),
    url: `${baseUrl.replace(/\/+$/, "")}/dashboard`,
  };
}

export interface DigestRunSummary {
  due: number;
  sent: number;
  /** Nothing to report that day, so no email. */
  quiet: number;
  failed: number;
  notConfigured?: true;
}

/**
 * The daily job's part: emails each switched-on owner their summary, at most once per India day, to their own verified
 * sign-in address only. The day is claimed in one atomic update before anything is built or sent, so overlapping runs cannot
 * send it twice; a failed send is logged and NOT retried that day. A quiet day (nothing to report) sends nothing.
 */
export async function runDueDigests(db: AppDb, today: string = todayIst()): Promise<DigestRunSummary> {
  const summary: DigestRunSummary = { due: 0, sent: 0, quiet: 0, failed: 0 };
  if (!emailConfigured()) return { ...summary, notConfigured: true };

  const due = await db
    .select({ workspaceId: o.workspaceId })
    .from(o)
    .innerJoin(schema.user, eq(schema.user.id, o.userId))
    .where(and(eq(o.enabled, true), eq(schema.user.emailVerified, true), or(isNull(o.lastSentOn), lt(o.lastSentOn, today))))
    .limit(MAX_PER_RUN);

  for (const { workspaceId } of due) {
    const [claimed] = await db
      .update(o)
      .set({ lastSentOn: today, updatedAt: new Date() })
      .where(and(eq(o.workspaceId, workspaceId), eq(o.enabled, true), or(isNull(o.lastSentOn), lt(o.lastSentOn, today))))
      .returning({ userId: o.userId, baseUrl: o.baseUrl });
    if (!claimed) continue; // another run claimed it, or it was switched off meanwhile
    summary.due++;
    try {
      const [owner] = await db.select({ email: schema.user.email }).from(schema.user).where(eq(schema.user.id, claimed.userId)).limit(1);
      if (!owner) {
        summary.failed++;
        continue;
      }
      const data = await buildDigest(db, workspaceId, today, claimed.baseUrl);
      if (digestIsEmpty(data)) {
        summary.quiet++;
        continue;
      }
      const mail = digestMessage(data);
      const sent = await sendDocumentMail({ to: owner.email, replyTo: owner.email, fromName: "QuoteCraft AI", subject: mail.subject, text: mail.text, html: mail.html });
      if (sent.ok) {
        summary.sent++;
      } else {
        summary.failed++;
        logEvent("warn", "digest.send_failed", { reason: sent.reason, detail: sent.detail.slice(0, 200) });
      }
    } catch (err) {
      summary.failed++;
      logEvent("warn", "digest.run_failed", { message: err instanceof Error ? err.message.slice(0, 200) : "unknown" });
    }
  }
  return summary;
}

