import { and, eq, gte, lte, sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import type { ExpenseCategory } from "@/db/schema/expenses";
import { categoryLabels } from "@/lib/expenses/categories";
import { expenseTotals, expenseTotalsByCategory, expenseTotalsByMonth } from "@/lib/expenses/repo";
import { parseRate, toInrMinor } from "@/lib/money/fx";
import { gstRegister, money, textCell } from "./gst-register";

const { payments: p, documents: d } = schema;

/**
 * Money in, money out, on a CASH basis: what was actually received (real payment rows, on the day they
 * were received) less what the owner recorded as spent (on the day it was spent). Nothing is estimated.
 *
 * - Payments on a document in another currency count in rupees at the rate the owner typed on that document.
 *   One with no usable rate is counted and listed as "not counted", never guessed.
 * - "Billed" is the GST register's total (rupee invoices less credit notes, by invoice date), shown beside
 *   the cash figures because billing and receiving fall in different periods.
 * - The GST position is tax charged on those invoices less the GST the owner typed on expenses. It is a rough
 *   figure for an accountant (it knows nothing about blocked credits or whether a vendor filed).
 */
export interface ProfitReport {
  from: string;
  to: string;
  received: bigint;
  paymentCount: number;
  /** Payments on other-currency invoices with no usable rate: left out of `received`. */
  receivedNotCounted: number;
  spent: bigint;
  expenseCount: number;
  kept: bigint;
  billed: bigint;
  /** Other-currency documents left out of `billed`. */
  billedOtherCurrency: number;
  gstCharged: bigint;
  gstOnExpenses: bigint;
  gstNet: bigint;
  byCategory: { category: ExpenseCategory; label: string; amount: bigint; gst: bigint }[];
  byMonth: { month: string; received: bigint; spent: bigint; kept: bigint }[];
}

export async function profitReport(db: AppDb, workspaceId: string, from: string, to: string): Promise<ProfitReport> {
  // RULE: workspace_id on every query. The payment's own workspace column is checked as well as the invoice's.
  const paid = await db
    .select({
      paidOn: p.paidOn,
      amount: p.amountMinor,
      currency: d.currency,
      rate: sql<string | null>`${d.content}->'form'->>'fxRate'`,
    })
    .from(p)
    .innerJoin(d, and(eq(d.id, p.documentId), eq(d.workspaceId, workspaceId)))
    .where(and(eq(p.workspaceId, workspaceId), gte(p.paidOn, from), lte(p.paidOn, to)));

  let received = 0n;
  let receivedNotCounted = 0;
  const receivedByMonth = new Map<string, bigint>();
  for (const r of paid) {
    let inr: bigint | null = null;
    if (r.currency === "INR" || r.currency === null) inr = r.amount;
    else if (r.rate) {
      try {
        inr = toInrMinor(r.amount, r.currency, parseRate(r.rate));
      } catch {
        inr = null;
      }
    }
    if (inr === null) {
      receivedNotCounted++;
      continue;
    }
    received += inr;
    const key = r.paidOn.slice(0, 7);
    receivedByMonth.set(key, (receivedByMonth.get(key) ?? 0n) + inr);
  }

  const [tot, cats, spentByMonth, reg] = await Promise.all([
    expenseTotals(db, workspaceId, { from, to }),
    expenseTotalsByCategory(db, workspaceId, from, to),
    expenseTotalsByMonth(db, workspaceId, from, to),
    gstRegister(db, workspaceId, from, to),
  ]);
  const spent = tot.amount;
  const gstOnExpenses = tot.gst;
  const gstCharged = reg.totals.cgst + reg.totals.sgst + reg.totals.igst;

  const months = [...new Set([...receivedByMonth.keys(), ...spentByMonth.keys()])].sort();
  return {
    from,
    to,
    received,
    paymentCount: paid.length - receivedNotCounted,
    receivedNotCounted,
    spent,
    expenseCount: tot.count,
    kept: received - spent,
    billed: reg.totals.total,
    billedOtherCurrency: reg.excluded.otherCurrency,
    gstCharged,
    gstOnExpenses,
    gstNet: gstCharged - gstOnExpenses,
    byCategory: cats.map((c) => ({ ...c, label: categoryLabels[c.category] })),
    byMonth: months.map((m) => {
      const r = receivedByMonth.get(m) ?? 0n;
      const s = spentByMonth.get(m) ?? 0n;
      return { month: m, received: r, spent: s, kept: r - s };
    }),
  };
}

/** The summary as a CSV: totals, then each month, then each category. Plain rupees, safe in spreadsheets. */
export function profitCsv(r: ProfitReport): string {
  const L: string[] = [];
  L.push(["Period", r.from, r.to].join(","));
  L.push(["Received (cash)", money(r.received)].join(","));
  L.push(["Spent", money(r.spent)].join(","));
  L.push(["Kept (received less spent)", money(r.kept)].join(","));
  L.push(["Billed (rupee invoices less credit notes)", money(r.billed)].join(","));
  L.push(["GST charged on invoices", money(r.gstCharged)].join(","));
  L.push(["GST included on expenses (as typed)", money(r.gstOnExpenses)].join(","));
  L.push(["Rough GST position", money(r.gstNet)].join(","));
  L.push("");
  L.push(["Month", "Received", "Spent", "Kept"].join(","));
  for (const m of r.byMonth) L.push([m.month, money(m.received), money(m.spent), money(m.kept)].join(","));
  L.push("");
  L.push(["Category", "Spent", "GST included"].join(","));
  for (const c of r.byCategory) L.push([textCell(c.label), money(c.amount), money(c.gst)].join(","));
  return "﻿" + L.join("\r\n") + "\r\n";
}
