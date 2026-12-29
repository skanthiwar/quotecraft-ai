import { and, eq, inArray } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { getBusinessProfile } from "@/lib/business/profile";
import { ISO_DATE, addDays, isValidIsoDate, todayIst } from "@/lib/dates";
import { GST_STATES, stateCodeOf, stateName } from "@/lib/gst/states";
import { parseScaled, percentLabel, shareDiscount } from "@/lib/money";
import { computeQuoteForm, type QuoteForm } from "@/lib/quotation/compute-form";
import { isUnitCode } from "@/lib/quotation/units";
import { money, monthRange, textCell } from "./gst-register";

const { documents: d, clients: c } = schema;

/**
 * GSTR-1 preparation: the issued invoices and credit notes of a period, sorted into the tables of Form GSTR-1, with a list of
 * everything that needs a person's attention. This is WORKING DATA, not a return: nothing is filed, and an accountant should check it.
 *
 * Every figure comes from the money engine (`computeQuoteForm`) run on the saved lines, exactly like the PDFs and the sales register.
 * Table totals are sums of per-document, per-rate figures and are never recomputed at summary level, so they match the PDFs to the paisa.
 * The same documents count as in the sales register (issued invoices by invoice date, issued credit notes by their own date, cancelled
 * invoices only when an issued credit note exists against them). Rupee documents only.
 */

/** Inter-state invoices to an unregistered buyer ABOVE this value (in paise) are listed one by one (Table 5). It was Rs 2,50,000 until July 2024 and is Rs 1,00,000 since August 2024. Confirm with your accountant. */
export const B2CL_LIMIT_MINOR = 100_000_00n;

export type Gstr1Table = "b2b" | "b2cl" | "b2cs" | "cdnr" | "cdnur" | "hsn" | "docs";
export const GSTR1_TABLES: Gstr1Table[] = ["b2b", "b2cl", "b2cs", "cdnr", "cdnur", "hsn", "docs"];

export interface Gstr1Rate {
  rateBps: number;
  taxable: bigint;
  cgst: bigint;
  sgst: bigint;
  igst: bigint;
}

export interface Gstr1Invoice {
  id: string;
  number: string;
  date: string;
  gstin: string;
  buyer: string;
  /** State code of the place of supply. */
  pos: string;
  value: bigint;
  rates: Gstr1Rate[];
}

export interface Gstr1Note extends Gstr1Invoice {
  /** The invoice this credit note is against. */
  originalNumber: string;
  originalDate: string;
  /** "B2CL" for an unregistered buyer's note against a Table 5 invoice. */
  urType: string;
}

export interface Gstr1B2cs {
  pos: string;
  rateBps: number;
  taxable: bigint;
  cgst: bigint;
  sgst: bigint;
  igst: bigint;
}

export interface Gstr1Hsn {
  hsn: string;
  description: string;
  /** "NA" for services (codes starting 99), the unit saved on the line for goods, or empty when a goods line has no unit. */
  uqc: string;
  /** Quantity in thousandths. */
  qty: bigint;
  rateBps: number;
  taxable: bigint;
  cgst: bigint;
  sgst: bigint;
  igst: bigint;
}

export interface Gstr1Series {
  nature: string;
  from: string;
  to: string;
  total: number;
  cancelled: number;
  /** Numbers inside the range that no issued or cancelled document in this period uses (drafts, deleted, or dated outside the period). */
  gaps: string[];
}

export interface Gstr1Issue {
  level: "fix" | "check";
  /** The document it is about, or "" for a general note. */
  doc: string;
  docId: string | null;
  /** Where to open the document, e.g. /invoices/<id>. */
  href: string | null;
  message: string;
}

export interface Gstr1 {
  from: string;
  to: string;
  seller: { gstin: string; pos: string | null };
  b2b: Gstr1Invoice[];
  b2cl: Gstr1Invoice[];
  b2cs: Gstr1B2cs[];
  cdnr: Gstr1Note[];
  cdnur: Gstr1Note[];
  hsn: Gstr1Hsn[];
  docs: Gstr1Series[];
  issues: Gstr1Issue[];
  /** Documents counted, and documents left out of every table with the reason. */
  counts: { invoices: number; creditNotes: number; unplaced: number; noGst: number; otherCurrency: number; unreadable: number };
}

// ---------------------------------------------------------------------------------------------------------------------
// Pure helpers

const norm = (s: string) => s.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
const STATE_BY_NAME = new Map<string, string>([
  ...Object.entries(GST_STATES).map(([code, name]) => [norm(name), code] as const),
  ["orissa", "21"], ["pondicherry", "34"], ["jammu and kashmir", "01"], ["dadra and nagar haveli", "26"], ["daman and diu", "26"], ["andaman and nicobar", "35"], ["nct of delhi", "07"], ["new delhi", "07"],
]);

/** A saved state, typed as a name ("Maharashtra", "Delhi") or with its code ("27", "27 Maharashtra"), as a two-digit state code. Null when it cannot be told. */
export function stateCodeFromText(text: string | null | undefined): string | null {
  const t = (text ?? "").trim();
  if (!t) return null;
  const lead = /^(\d{2})\b/.exec(t);
  if (lead && GST_STATES[lead[1]]) return lead[1];
  return STATE_BY_NAME.get(norm(t)) ?? null;
}

const posLabel = (code: string) => `${code}-${stateName(code)}`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dateText = (iso: string) => `${iso.slice(8, 10)}-${MONTHS[Number(iso.slice(5, 7)) - 1]}-${iso.slice(0, 4)}`;
const isService = (hsn: string) => hsn.startsWith("99");

/** Quantity in thousandths as plain text: 2500n -> "2.5". */
export function qtyText(v: bigint): string {
  const neg = v < 0n;
  const a = neg ? -v : v;
  const whole = a / 1000n;
  const frac = String(a % 1000n).padStart(3, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole}${frac ? `.${frac}` : ""}`;
}

/** The period to show: the dates given when they are valid, otherwise the last whole month. */
export function parseGstr1Range(from: unknown, to: unknown, today: string): { from: string; to: string } {
  const ok = (v: unknown): v is string => typeof v === "string" && ISO_DATE.test(v) && isValidIsoDate(v);
  if (ok(from) && ok(to) && from <= to) return { from, to };
  return monthRange(addDays(monthRange(today).from, -1));
}

interface DocFigures {
  total: bigint;
  taxKind: "none" | "gst_intra" | "gst_inter" | "single";
  rates: Gstr1Rate[];
  lines: { hsn: string; unit: string; description: string; qty: bigint; rateBps: number; taxable: bigint; cgst: bigint; sgst: bigint; igst: bigint }[];
}

/**
 * One document's figures from the money engine, per rate and per line. The engine taxes each rate's taxable value once; that tax is
 * then split across the lines of the rate in proportion to their taxable values with the same exact-to-the-paisa sharing the engine
 * uses for discounts, so the line figures always add back to the document's figures.
 */
export function docFigures(form: QuoteForm): DocFigures | null {
  const out = computeQuoteForm(form);
  if (!out.ok) return null;
  const { input, result } = out;
  const none = input.tax.kind === "none";
  const docRate = input.tax.kind === "none" ? 0 : input.tax.rateBps;
  const shares = shareDiscount(result.lines.map((l) => l.amount), result.discount);
  const taxable = result.lines.map((l, i) => l.amount - shares[i]);
  const rateOf = (i: number) => (none ? 0 : input.lines[i].rateBps ?? docRate);

  const groups = new Map<number, bigint>();
  taxable.forEach((t, i) => groups.set(rateOf(i), (groups.get(rateOf(i)) ?? 0n) + t));
  let order = [...groups.keys()].filter((r) => groups.get(r)! > 0n).sort((x, y) => x - y);
  if (order.length === 0) order = [docRate];

  const rates: Gstr1Rate[] = order.map((rateBps, i) => {
    const row: Gstr1Rate = { rateBps, taxable: groups.get(rateBps) ?? 0n, cgst: 0n, sgst: 0n, igst: 0n };
    if (input.tax.kind === "gst_intra") {
      row.cgst = result.taxLines[i * 2]?.amount ?? 0n;
      row.sgst = result.taxLines[i * 2 + 1]?.amount ?? 0n;
    } else if (input.tax.kind === "gst_inter") {
      row.igst = result.taxLines[i]?.amount ?? 0n;
    }
    return row;
  });

  const lines = input.lines.map((_, i) => ({
    hsn: (form.lines[i]?.hsn ?? "").trim(),
    unit: isUnitCode((form.lines[i]?.unit ?? "").trim()) ? (form.lines[i].unit ?? "").trim() : "",
    description: (form.lines[i]?.description ?? "").trim(),
    qty: (() => {
      try {
        return parseScaled((form.lines[i]?.quantity ?? "").trim() === "" ? "0" : form.lines[i].quantity, 3, "quantity");
      } catch {
        return 0n;
      }
    })(),
    rateBps: rateOf(i),
    taxable: taxable[i],
    cgst: 0n,
    sgst: 0n,
    igst: 0n,
  }));
  for (const r of rates) {
    const idx = lines.map((l, i) => (l.rateBps === r.rateBps ? i : -1)).filter((i) => i >= 0);
    const t = idx.map((i) => lines[i].taxable);
    const cg = shareDiscount(t, r.cgst);
    const sg = shareDiscount(t, r.sgst);
    const ig = shareDiscount(t, r.igst);
    idx.forEach((li, k) => {
      lines[li].cgst = cg[k];
      lines[li].sgst = sg[k];
      lines[li].igst = ig[k];
    });
  }
  return { total: result.total, taxKind: input.tax.kind, rates, lines };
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

/** "INV-2026-27-0007" -> { series: "INV-2026-27-", n: 7 }. Null when the number does not end in digits. */
function splitNumber(num: string): { series: string; n: number; width: number } | null {
  const m = /^(.*?)(\d{1,9})$/.exec(num);
  return m ? { series: m[1], n: Number(m[2]), width: m[2].length } : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// The loader

type Row = {
  id: string; type: "invoice" | "credit_note"; number: string | null; status: string; clientName: string; clientId: string | null; currency: string | null;
  content: unknown; createdAt: Date; gstin: string | null; clientState: string | null;
};

interface Placed {
  row: Row;
  date: string;
  fig: DocFigures;
  pos: string;
  registered: boolean;
  gstin: string;
}

export async function gstr1(db: AppDb, workspaceId: string, from: string, to: string): Promise<Gstr1> {
  const profile = await getBusinessProfile(db, workspaceId);
  const sellerPos = stateCodeOf(profile.gstin) ?? stateCodeFromText(profile.state);
  // RULE: workspace_id on every query, including the client join.
  const found: Row[] = await db
    .select({ id: d.id, type: d.type, number: d.number, status: d.status, clientName: d.clientName, clientId: d.clientId, currency: d.currency, content: d.content, createdAt: d.createdAt, gstin: c.gstin, clientState: c.state })
    .from(d)
    .leftJoin(c, and(eq(c.id, d.clientId), eq(c.workspaceId, workspaceId)))
    .where(and(eq(d.workspaceId, workspaceId), inArray(d.type, ["invoice", "credit_note"]))) as Row[];

  const byId = new Map(found.map((r) => [r.id, r]));
  const creditedInvoices = new Set<string>();
  for (const r of found) if (r.type === "credit_note" && r.status === "sent") { const id = invoiceIdOf(r.content); if (id) creditedInvoices.add(id); }

  const issues: Gstr1Issue[] = [];
  const counts = { invoices: 0, creditNotes: 0, unplaced: 0, noGst: 0, otherCurrency: 0, unreadable: 0 };
  const note = (level: Gstr1Issue["level"], r: Pick<Row, "id" | "number"> & Partial<Pick<Row, "type">> | null, message: string) =>
    issues.push({ level, doc: r?.number ?? "", docId: r?.id ?? null, href: r ? `/${(r.type ?? "invoice") === "credit_note" ? "credit-notes" : "invoices"}/${r.id}` : null, message });
  if (!profile.gstin) note("fix", null, "Your business profile has no GSTIN. Add it in Settings; a GSTR-1 needs it.");
  if (!sellerPos) note("fix", null, "Your own state could not be worked out from your GSTIN or the state in your business profile, so the place of supply of same-state invoices is unknown.");

  const included = (r: Row) => (r.type === "credit_note" ? r.status === "sent" : r.status === "sent" || r.status === "paid" || (r.status === "void" && creditedInvoices.has(r.id)));

  /** Works out where and to whom a document was supplied. Null (with an issue) when it cannot be done honestly. */
  function place(r: Row, date: string, source: Row = r): Placed | null {
    if (r.currency !== "INR") { counts.otherCurrency++; return null; }
    const form = formOf(r.content);
    const fig = form ? docFigures(form) : null;
    if (!fig) { counts.unreadable++; note("fix", r, "The saved lines no longer calculate, so this document is left out. Open and re-save it."); return null; }
    if (fig.taxKind === "none" || fig.taxKind === "single") { counts.noGst++; return null; }
    const buyerPos = stateCodeOf(source.gstin) ?? stateCodeFromText(source.clientState);
    let pos: string | null;
    if (fig.taxKind === "gst_intra") {
      pos = sellerPos;
      if (!pos) { counts.unplaced++; note("fix", r, "Tax is CGST + SGST but your own state is unknown, so the place of supply cannot be set."); return null; }
      if (buyerPos && buyerPos !== pos) note("check", r, `Tax is CGST + SGST (same state) but the client is in ${stateName(buyerPos)}. Check the tax setting.`);
    } else {
      pos = buyerPos;
      if (!pos) { counts.unplaced++; note("fix", r, "Tax is IGST but the client's state is unknown (no GSTIN and no state saved), so the place of supply cannot be set. Link a saved client with a state, then re-save."); return null; }
      if (sellerPos && pos === sellerPos) note("check", r, `Tax is IGST (other state) but the client is in ${stateName(pos)}, your own state. Check the tax setting.`);
    }
    if (!source.clientId) note("check", r, "Written for a typed name, not a saved client, so it is treated as a sale to an unregistered buyer. If this buyer has a GSTIN, link the saved client and re-save.");
    const gstin = source.gstin ?? "";
    if (fig.lines.some((l) => !l.hsn)) note("check", r, "Some lines have no HSN or SAC code. Table 12 needs one for each.");
    return { row: r, date, fig, pos, registered: gstin !== "", gstin };
  }

  const b2b: Gstr1Invoice[] = [];
  const b2cl: Gstr1Invoice[] = [];
  const b2cs = new Map<string, Gstr1B2cs>();
  const cdnr: Gstr1Note[] = [];
  const cdnur: Gstr1Note[] = [];
  const hsn = new Map<string, Gstr1Hsn>();
  const classOf = new Map<string, "b2b" | "b2cl" | "b2cs">(); // how each placed invoice was reported (for its credit notes)

  const addB2cs = (p: Placed, sign: bigint) => {
    for (const r of p.fig.rates) {
      const key = `${p.pos}|${r.rateBps}`;
      const cur = b2cs.get(key) ?? { pos: p.pos, rateBps: r.rateBps, taxable: 0n, cgst: 0n, sgst: 0n, igst: 0n };
      cur.taxable += r.taxable * sign; cur.cgst += r.cgst * sign; cur.sgst += r.sgst * sign; cur.igst += r.igst * sign;
      b2cs.set(key, cur);
    }
  };
  const addHsn = (p: Placed, sign: bigint) => {
    for (const l of p.fig.lines) {
      if (l.taxable === 0n && l.qty === 0n) continue;
      const uqc = isService(l.hsn) ? "NA" : l.unit;
      const key = `${l.hsn}|${uqc}|${l.rateBps}`;
      const cur = hsn.get(key) ?? { hsn: l.hsn, description: l.description.slice(0, 30), uqc, qty: 0n, rateBps: l.rateBps, taxable: 0n, cgst: 0n, sgst: 0n, igst: 0n };
      cur.qty += l.qty * sign; cur.taxable += l.taxable * sign; cur.cgst += l.cgst * sign; cur.igst += l.igst * sign; cur.sgst += l.sgst * sign;
      hsn.set(key, cur);
    }
  };

  const todo = found.filter((r) => included(r) && (() => { const dt = issueDateOf(r.content, r.createdAt); return dt >= from && dt <= to; })());
  todo.sort((a, b) => (issueDateOf(a.content, a.createdAt) + (a.number ?? "")).localeCompare(issueDateOf(b.content, b.createdAt) + (b.number ?? "")));

  // Invoices first, so a credit note can look up how its invoice was reported.
  const invoiceClass = new Map<string, "b2b" | "b2cl" | "b2cs">();
  const classify = (p: Placed): "b2b" | "b2cl" | "b2cs" =>
    p.registered ? "b2b" : p.pos !== sellerPos && p.fig.total > B2CL_LIMIT_MINOR ? "b2cl" : "b2cs";
  for (const r of todo.filter((x) => x.type === "invoice")) {
    const date = issueDateOf(r.content, r.createdAt);
    const p = place(r, date);
    if (!p) continue;
    counts.invoices++;
    const kind = classify(p);
    invoiceClass.set(r.id, kind);
    classOf.set(r.id, kind);
    const inv: Gstr1Invoice = { id: r.id, number: r.number ?? "", date, gstin: p.gstin, buyer: r.clientName, pos: p.pos, value: p.fig.total, rates: p.fig.rates };
    if (kind === "b2b") b2b.push(inv);
    else if (kind === "b2cl") b2cl.push(inv);
    else addB2cs(p, 1n);
    addHsn(p, 1n);
  }
  for (const r of todo.filter((x) => x.type === "credit_note")) {
    const date = issueDateOf(r.content, r.createdAt);
    const origId = invoiceIdOf(r.content);
    const orig = origId ? byId.get(origId) ?? null : null;
    const p = place(r, date, orig && !r.clientId ? orig : r);
    if (!p) continue;
    counts.creditNotes++;
    const origKind = orig && orig.type === "invoice" ? (invoiceClass.get(orig.id) ?? null) : null;
    const origDate = orig ? issueDateOf(orig.content, orig.createdAt) : "";
    const base = { id: r.id, number: r.number ?? "", date, gstin: p.gstin, buyer: r.clientName, pos: p.pos, value: p.fig.total, rates: p.fig.rates, originalNumber: orig?.number ?? "", originalDate: origDate };
    if (p.registered) cdnr.push({ ...base, urType: "" });
    else if (origKind === "b2cl" || (!origKind && p.pos !== sellerPos && p.fig.total > B2CL_LIMIT_MINOR)) cdnur.push({ ...base, urType: "B2CL" });
    else addB2cs(p, -1n); // against a small unregistered sale: netted in Table 7
    if (!orig) note("check", r, "The invoice this credit note is against could not be found, so its original invoice number and date are blank.");
    addHsn(p, -1n);
  }

  // Goods lines: Table 12 needs a unit and the product does not store one yet.
  const goods = [...hsn.values()].filter((h) => h.hsn && !h.uqc);
  if (goods.length > 0) note("check", null, `${goods.length} line group${goods.length === 1 ? "" : "s"} in the HSN summary ${goods.length === 1 ? "is" : "are"} goods (HSN codes not starting 99) and no unit of measure is saved on ${goods.length === 1 ? "it" : "them"}, so the unit is left blank. Pick a unit on the line items, then save again.`);
  if ([...hsn.values()].some((h) => !h.hsn)) note("check", null, "Some lines in the HSN summary have no HSN or SAC code and are grouped under a blank code.");
  if (counts.noGst > 0) note("check", null, `${counts.noGst} document${counts.noGst === 1 ? " has" : "s have"} no GST on it. Nil-rated, exempt and non-GST supplies go in Table 8, which this page does not prepare, so ${counts.noGst === 1 ? "it is" : "they are"} left out.`);
  if (counts.otherCurrency > 0) note("check", null, `${counts.otherCurrency} document${counts.otherCurrency === 1 ? " is" : "s are"} not in rupees (exports go in Table 6A, which this page does not prepare), so ${counts.otherCurrency === 1 ? "it is" : "they are"} left out.`);
  for (const inv of b2b) if (!/^[A-Za-z0-9/-]{1,16}$/.test(inv.number)) note("fix", inv, "An invoice number can have at most 16 characters: letters, digits, - and /.");
  for (const inv of b2cl) if (!/^[A-Za-z0-9/-]{1,16}$/.test(inv.number)) note("fix", inv, "An invoice number can have at most 16 characters: letters, digits, - and /.");

  // Table 13: number series issued in the period.
  const docs: Gstr1Series[] = [];
  for (const [type, nature] of [["invoice", "Invoices for outward supply"], ["credit_note", "Credit Note"]] as const) {
    const inPeriod = found.filter((r) => r.type === type && r.number && (r.status === "sent" || r.status === "paid" || r.status === "void") && (() => { const dt = issueDateOf(r.content, r.createdAt); return dt >= from && dt <= to; })());
    const series = new Map<string, { nums: Map<number, boolean>; width: number }>();
    for (const r of inPeriod) {
      const s = splitNumber(r.number!);
      if (!s) continue;
      const cur = series.get(s.series) ?? { nums: new Map(), width: s.width };
      cur.nums.set(s.n, r.status === "void");
      series.set(s.series, cur);
    }
    for (const [prefix, s] of [...series.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      const all = [...s.nums.keys()].sort((a, b) => a - b);
      const lo = all[0];
      const hi = all[all.length - 1];
      const fmt = (n: number) => `${prefix}${String(n).padStart(s.width, "0")}`;
      const gaps: string[] = [];
      for (let n = lo; n <= hi && gaps.length < 50; n++) if (!s.nums.has(n)) gaps.push(fmt(n));
      docs.push({ nature, from: fmt(lo), to: fmt(hi), total: hi - lo + 1, cancelled: [...s.nums.values()].filter(Boolean).length, gaps });
    }
  }
  for (const s of docs) if (s.gaps.length > 0) note("check", null, `${s.nature}, series ${s.from} to ${s.to}: ${s.gaps.length >= 50 ? "at least 50" : s.gaps.length} number${s.gaps.length === 1 ? "" : "s"} in the range ${s.gaps.length === 1 ? "is" : "are"} not an issued or cancelled document in this period (a deleted or unissued draft, or dated in another period): ${s.gaps.slice(0, 8).join(", ")}${s.gaps.length > 8 ? ", …" : ""}. You may be asked to explain these.`);

  return {
    from, to,
    seller: { gstin: profile.gstin ?? "", pos: sellerPos },
    b2b, b2cl, cdnr, cdnur, docs, issues, counts,
    b2cs: [...b2cs.values()].sort((a, b) => a.pos.localeCompare(b.pos) || a.rateBps - b.rateBps),
    hsn: [...hsn.values()].sort((a, b) => a.hsn.localeCompare(b.hsn) || a.rateBps - b.rateBps),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// CSV, one file per table, columns in the order of the portal's tables. Amounts are plain rupees; text is formula-safe.

const pct = (bps: number) => percentLabel(bps);
const csv = (head: string[], rows: string[][]) => "﻿" + [head.join(","), ...rows.map((r) => r.join(","))].join("\r\n") + "\r\n";

export const TABLE_TITLES: Record<Gstr1Table, string> = {
  b2b: "4A B2B invoices",
  b2cl: "5 B2C large invoices",
  b2cs: "7 B2C small (summary)",
  cdnr: "9B Credit notes, registered buyers",
  cdnur: "9B Credit notes, unregistered buyers",
  hsn: "12 HSN / SAC summary",
  docs: "13 Documents issued",
};

export function gstr1Csv(g: Gstr1, table: Gstr1Table): string {
  const tax = (r: Gstr1Rate) => [money(r.cgst), money(r.sgst), money(r.igst)];
  switch (table) {
    case "b2b":
      return csv(
        ["GSTIN/UIN of Recipient", "Receiver Name", "Invoice Number", "Invoice date", "Invoice Value", "Place Of Supply", "Reverse Charge", "Applicable % of Tax Rate", "Invoice Type", "E-Commerce GSTIN", "Rate", "Taxable Value", "Cess Amount", "CGST (for checking)", "SGST (for checking)", "IGST (for checking)"],
        g.b2b.flatMap((i) => i.rates.map((r) => [textCell(i.gstin), textCell(i.buyer), textCell(i.number), dateText(i.date), money(i.value), posLabel(i.pos), "N", "", "Regular", "", pct(r.rateBps), money(r.taxable), "0.00", ...tax(r)])),
      );
    case "b2cl":
      return csv(
        ["Invoice Number", "Invoice date", "Invoice Value", "Place Of Supply", "Applicable % of Tax Rate", "Rate", "Taxable Value", "Cess Amount", "E-Commerce GSTIN", "CGST (for checking)", "SGST (for checking)", "IGST (for checking)"],
        g.b2cl.flatMap((i) => i.rates.map((r) => [textCell(i.number), dateText(i.date), money(i.value), posLabel(i.pos), "", pct(r.rateBps), money(r.taxable), "0.00", "", ...tax(r)])),
      );
    case "b2cs":
      return csv(
        ["Type", "Place Of Supply", "Applicable % of Tax Rate", "Rate", "Taxable Value", "Cess Amount", "E-Commerce GSTIN", "CGST (for checking)", "SGST (for checking)", "IGST (for checking)"],
        g.b2cs.map((r) => ["OE", posLabel(r.pos), "", pct(r.rateBps), money(r.taxable), "0.00", "", money(r.cgst), money(r.sgst), money(r.igst)]),
      );
    case "cdnr":
      return csv(
        ["GSTIN/UIN of Recipient", "Receiver Name", "Note Number", "Note Date", "Note Type", "Place Of Supply", "Reverse Charge", "Note Supply Type", "Note Value", "Applicable % of Tax Rate", "Rate", "Taxable Value", "Cess Amount", "Original Invoice Number", "Original Invoice Date", "CGST (for checking)", "SGST (for checking)", "IGST (for checking)"],
        g.cdnr.flatMap((n) => n.rates.map((r) => [textCell(n.gstin), textCell(n.buyer), textCell(n.number), dateText(n.date), "C", posLabel(n.pos), "N", "Regular", money(n.value), "", pct(r.rateBps), money(r.taxable), "0.00", textCell(n.originalNumber), n.originalDate ? dateText(n.originalDate) : "", ...tax(r)])),
      );
    case "cdnur":
      return csv(
        ["UR Type", "Note Number", "Note Date", "Note Type", "Place Of Supply", "Note Value", "Applicable % of Tax Rate", "Rate", "Taxable Value", "Cess Amount", "Original Invoice Number", "Original Invoice Date", "CGST (for checking)", "SGST (for checking)", "IGST (for checking)"],
        g.cdnur.flatMap((n) => n.rates.map((r) => [n.urType, textCell(n.number), dateText(n.date), "C", posLabel(n.pos), money(n.value), "", pct(r.rateBps), money(r.taxable), "0.00", textCell(n.originalNumber), n.originalDate ? dateText(n.originalDate) : "", ...tax(r)])),
      );
    case "hsn":
      return csv(
        ["HSN", "Description", "UQC", "Total Quantity", "Total Value", "Rate", "Taxable Value", "Integrated Tax Amount", "Central Tax Amount", "State/UT Tax Amount", "Cess Amount"],
        g.hsn.map((h) => [textCell(h.hsn), textCell(h.description), h.uqc, qtyText(h.qty), money(h.taxable + h.cgst + h.sgst + h.igst), pct(h.rateBps), money(h.taxable), money(h.igst), money(h.cgst), money(h.sgst), "0.00"]),
      );
    case "docs":
      return csv(
        ["Nature of Document", "Sr. No. From", "Sr. No. To", "Total Number", "Cancelled", "Net Issued", "Numbers in the range not issued (for checking)"],
        g.docs.map((s) => [s.nature, textCell(s.from), textCell(s.to), String(s.total), String(s.cancelled), String(s.total - s.cancelled), textCell(s.gaps.join(" "))]),
      );
  }
}
