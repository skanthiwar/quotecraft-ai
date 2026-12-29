import { and, eq, gte, lt, sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { addDays } from "@/lib/dates";

const { payments: p, documents: d, gatewayPayments: gp } = schema;

export interface ReceivedThisMonth {
  /** Payment rows dated this month, in rupee invoices. */
  count: number;
  total: bigint;
  /** Of the total: paid online (through the owner's Razorpay) and recorded by hand. */
  online: bigint;
  manual: bigint;
  /** Money was also recorded on invoices in another currency; it is not added into the rupee figures. */
  hasOtherCurrency: boolean;
  monthLabel: string;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * Money recorded as received in the current India calendar month (by the payment's own date), added up by the server from saved
 * payments. "Online" means the payment was recorded from a confirmed Razorpay payment (a link in gateway_payments), everything else is
 * "manual". Different currencies are never added together: rupees are shown and a note says other currencies exist.
 * RULE: workspace-scoped.
 */
export async function receivedThisMonth(db: AppDb, workspaceId: string, today: string): Promise<ReceivedThisMonth> {
  const first = `${today.slice(0, 7)}-01`;
  const next = addDays(`${today.slice(0, 7)}-28`, 4).slice(0, 7) + "-01"; // always lands in the next month
  const rows = await db
    .select({
      currency: d.currency,
      count: sql<number>`count(*)::int`,
      total: sql<string>`coalesce(sum(${p.amountMinor}), 0)::text`,
      online: sql<string>`coalesce(sum(case when ${gp.id} is not null then ${p.amountMinor} else 0 end), 0)::text`,
    })
    .from(p)
    .innerJoin(d, eq(d.id, p.documentId))
    .leftJoin(gp, and(eq(gp.recordedPaymentId, p.id), eq(gp.workspaceId, p.workspaceId)))
    .where(and(eq(p.workspaceId, workspaceId), gte(p.paidOn, first), lt(p.paidOn, next)))
    .groupBy(d.currency);
  const inr = rows.find((r) => r.currency === "INR");
  const total = BigInt(inr?.total ?? "0");
  const online = BigInt(inr?.online ?? "0");
  return {
    count: inr?.count ?? 0,
    total,
    online,
    manual: total - online,
    hasOtherCurrency: rows.some((r) => r.currency !== "INR" && r.count > 0),
    monthLabel: `${MONTHS[Number(today.slice(5, 7)) - 1]} ${today.slice(0, 4)}`,
  };
}
