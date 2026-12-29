import { and, eq, inArray } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { ISO_DATE, isValidIsoDate, todayIst } from "@/lib/dates";
import { shareDiscount, toPlainDecimal } from "@/lib/money";
import { computeQuoteForm, type QuoteForm } from "@/lib/quotation/compute-form";

const { documents: d, clients: c } = schema;

/**
 * GST sales register: every issued tax invoice and credit note in a date range, with the taxable value
 * and CGST / SGST / IGST of each, so an accountant can prepare the monthly return.
 *
 * NOTHING here is calculated from scratch. Each document's figures come from the same money engine that
 * produced its PDF (`computeQuoteForm`), run again on the saved lines. Credit notes count as negatives.
 *
 * What is included (INR only, because GST is in rupees):
 *  - invoices marked Sent or Paid, by invoice date;
 *  - issued credit notes, by their own date;
 *  - cancelled invoices only when an issued credit note exists against them (the credit note cancelled
 *    them, so both must show or the register would not net to zero).
 * Drafts and manually cancelled invoices are left out. Documents in other currencies are counted, not listed.
 */

export type RegisterKind = "invoice" | "credit_note";

export interface RegisterRow {
  id: string;
  kind: RegisterKind;
  number: string;
  /** YYYY-MM-DD */
  date: string;
  clientName: string;
  gstin: string;
  /** All amounts in paise. Negative for credit notes. */
  taxable: bigint;
  cgst: bigint;
  sgst: bigint;
  igst: bigint;
  total: bigint;
}

export interface RateRow {
  /** GST rate in basis points (1800 = 18%). */
  rateBps: number;
  taxable: bigint;
  cgst: bigint;
  sgst: bigint;
  igst: bigint;
}

export interface MonthRow {
  /** YYYY-MM */
  month: string;
  invoices: number;
  creditNotes: number;
  taxable: bigint;
  cgst: bigint;
  sgst: bigint;
  igst: bigint;
  total: bigint;
}

export interface Totals {
  taxable: bigint;
  cgst: bigint;
  sgst: bigint;
  igst: bigint;
  total: bigint;
}

export interface GstRegister {
  from: string;
  to: string;
  rows: RegisterRow[];
  byRate: RateRow[];
  byMonth: MonthRow[];
  totals: Totals;
  /** Documents left out: not in rupees, or whose saved lines no longer calculate. */
  excluded: { otherCurrency: number; unreadable: number };
}

const zero = (): Totals => ({ taxable: 0n, cgst: 0n, sgst: 0n, igst: 0n, total: 0n });

/** The Indian financial year (April to March) that a date falls in: "2026-27" starts 2026-04-01. */
export function financialYearRange(iso: string): { from: string; to: string; label: string } {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  const start = m >= 4 ? y : y - 1;
  return { from: `${start}-04-01`, to: `${start + 1}-03-31`, label: `${start}-${String(start + 1).slice(2)}` };
}

/** First and last day of the month a date falls in. */
export function monthRange(iso: string): { from: string; to: string } {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, "0");
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, "0")}` };
}

/** Reads a date range from the address bar. Anything invalid or back to front falls back to the current financial year. */
export function parseRange(from: unknown, to: unknown, today: string): { from: string; to: string } {
  const ok = (v: unknown): v is string => typeof v === "string" && ISO_DATE.test(v) && isValidIsoDate(v);
  if (ok(from) && ok(to) && from <= to) return { from, to };
  const fy = financialYearRange(today);
  return { from: fy.from, to: fy.to };
}

interface Figures {
  taxable: bigint;
  cgst: bigint;
  sgst: bigint;
  igst: bigint;
  total: bigint;
  byRate: RateRow[];
}

/** One document's figures, from the money engine. Null when the saved lines no longer calculate. */
function figuresOf(form: QuoteForm): Figures | null {
  const out = computeQuoteForm(form);
  if (!out.ok) return null;
  const { input, result } = out;
  let cgst = 0n;
  let sgst = 0n;
  let igst = 0n;
  for (const t of result.taxLines) {
    if (t.label.startsWith("CGST")) cgst += t.amount;
    else if (t.label.startsWith("SGST")) sgst += t.amount;
    else if (t.label.startsWith("IGST")) igst += t.amount;
  }

  // Taxable value per GST rate, the same way the engine groups it: each line less its share of the discount.
  const rateOfDoc = input.tax.kind === "none" ? 0 : input.tax.rateBps;
  const shares = shareDiscount(result.lines.map((l) => l.amount), result.discount);
  const groups = new Map<number, bigint>();
  input.lines.forEach((line, i) => {
    const rate = input.tax.kind === "none" ? 0 : (line.rateBps ?? rateOfDoc);
    groups.set(rate, (groups.get(rate) ?? 0n) + result.lines[i].amount - shares[i]);
  });
  let rates = [...groups.keys()].filter((r) => groups.get(r)! > 0n).sort((x, y) => x - y);
  if (rates.length === 0) rates = [rateOfDoc];

  // The engine writes the tax lines rate by rate, in this same order: take the amounts from it directly.
  const byRate: RateRow[] = rates.map((rateBps, i) => {
    const row: RateRow = { rateBps, taxable: groups.get(rateBps) ?? 0n, cgst: 0n, sgst: 0n, igst: 0n };
    if (input.tax.kind === "gst_intra") {
      row.cgst = result.taxLines[i * 2]?.amount ?? 0n;
      row.sgst = result.taxLines[i * 2 + 1]?.amount ?? 0n;
    } else if (input.tax.kind === "gst_inter") {
      row.igst = result.taxLines[i]?.amount ?? 0n;
    }
    return row;
  });
  return { taxable: result.taxable, cgst, sgst, igst, total: result.total, byRate };
}

const issueDateOf = (content: unknown, createdAt: Date): string => {
  const v = (content as { issueDate?: unknown } | null)?.issueDate;
  return typeof v === "string" && isValidIsoDate(v) ? v : todayIst(createdAt);
};

const formOf = (content: unknown): QuoteForm | null => {
  const f = (content as { form?: unknown } | null)?.form;
  return f && typeof f === "object" ? (f as QuoteForm) : null;
};

const invoiceIdOf = (content: unknown): string | null => {
  const v = (content as { invoiceId?: unknown } | null)?.invoiceId;
  return typeof v === "string" ? v : null;
};

export async function gstRegister(db: AppDb, workspaceId: string, from: string, to: string): Promise<GstRegister> {
  // RULE: workspace_id on every query, including the client join.
  const found = await db
    .select({
      id: d.id,
      type: d.type,
      number: d.number,
      status: d.status,
      clientName: d.clientName,
      currency: d.currency,
      content: d.content,
      createdAt: d.createdAt,
      gstin: c.gstin,
    })
    .from(d)
    .leftJoin(c, and(eq(c.id, d.clientId), eq(c.workspaceId, workspaceId)))
    .where(and(eq(d.workspaceId, workspaceId), inArray(d.type, ["invoice", "credit_note"])));

  // Invoices that have an issued credit note against them.
  const credited = new Set<string>();
  for (const r of found) {
    if (r.type === "credit_note" && r.status === "sent") {
      const id = invoiceIdOf(r.content);
      if (id) credited.add(id);
    }
  }

  const excluded = { otherCurrency: 0, unreadable: 0 };
  const rows: RegisterRow[] = [];
  const rateMap = new Map<number, RateRow>();

  for (const r of found) {
    const isCredit = r.type === "credit_note";
    const counts = isCredit ? r.status === "sent" : r.status === "sent" || r.status === "paid" || (r.status === "void" && credited.has(r.id));
    if (!counts) continue;
    const date = issueDateOf(r.content, r.createdAt);
    if (date < from || date > to) continue;
    if (r.currency !== "INR") {
      excluded.otherCurrency++;
      continue;
    }
    const form = formOf(r.content);
    const fig = form ? figuresOf(form) : null;
    if (!fig) {
      excluded.unreadable++;
      continue;
    }
    const sign = isCredit ? -1n : 1n;
    rows.push({
      id: r.id,
      kind: isCredit ? "credit_note" : "invoice",
      number: r.number ?? "",
      date,
      clientName: r.clientName,
      gstin: r.gstin ?? "",
      taxable: fig.taxable * sign,
      cgst: fig.cgst * sign,
      sgst: fig.sgst * sign,
      igst: fig.igst * sign,
      total: fig.total * sign,
    });
    for (const g of fig.byRate) {
      const cur = rateMap.get(g.rateBps) ?? { rateBps: g.rateBps, taxable: 0n, cgst: 0n, sgst: 0n, igst: 0n };
      cur.taxable += g.taxable * sign;
      cur.cgst += g.cgst * sign;
      cur.sgst += g.sgst * sign;
      cur.igst += g.igst * sign;
      rateMap.set(g.rateBps, cur);
    }
  }

  rows.sort((a, b) => (a.date === b.date ? a.number.localeCompare(b.number) : a.date < b.date ? -1 : 1));

  const totals = zero();
  const months = new Map<string, MonthRow>();
  for (const r of rows) {
    totals.taxable += r.taxable;
    totals.cgst += r.cgst;
    totals.sgst += r.sgst;
    totals.igst += r.igst;
    totals.total += r.total;
    const key = r.date.slice(0, 7);
    const m = months.get(key) ?? { month: key, invoices: 0, creditNotes: 0, ...zero() };
    if (r.kind === "invoice") m.invoices++;
    else m.creditNotes++;
    m.taxable += r.taxable;
    m.cgst += r.cgst;
    m.sgst += r.sgst;
    m.igst += r.igst;
    m.total += r.total;
    months.set(key, m);
  }

  return {
    from,
    to,
    rows,
    byRate: [...rateMap.values()].sort((a, b) => a.rateBps - b.rateBps),
    byMonth: [...months.values()].sort((a, b) => (a.month < b.month ? -1 : 1)),
    totals,
    excluded,
  };
}

/** A cell of text that a spreadsheet must never run as a formula (a client could be named "=HYPERLINK(...)"). */
export function textCell(v: string): string {
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Signed rupees with two decimals: -1180050n -> "-11800.50" (toPlainDecimal never shows a minus). */
export const money = (v: bigint) => (v < 0n ? "-" : "") + toPlainDecimal(v < 0n ? -v : v, "INR");

/** The register as a CSV file (opens in Excel, Google Sheets and accounting software). Amounts are plain rupees. */
export function registerCsv(reg: GstRegister): string {
  const head = ["Date", "Document", "Number", "Client", "Client GSTIN", "Taxable value", "CGST", "SGST", "IGST", "Total"];
  const lines = [head.join(",")];
  for (const r of reg.rows) {
    lines.push(
      [r.date, r.kind === "invoice" ? "Tax invoice" : "Credit note", textCell(r.number), textCell(r.clientName), textCell(r.gstin), money(r.taxable), money(r.cgst), money(r.sgst), money(r.igst), money(r.total)].join(","),
    );
  }
  const t = reg.totals;
  lines.push(["", "", "", "Total", "", money(t.taxable), money(t.cgst), money(t.sgst), money(t.igst), money(t.total)].join(","));
  return "﻿" + lines.join("\r\n") + "\r\n"; // BOM so Excel reads the file as UTF-8
}
