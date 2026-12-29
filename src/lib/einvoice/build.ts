import { isValidGstin } from "@/lib/business/gstin";
import { isValidIsoDate } from "@/lib/dates";
import { GST_STATES, stateCodeOf } from "@/lib/gst/states";
import { divRoundHalfUp, shareDiscount, toPlainDecimal } from "@/lib/money";
import { computeQuoteForm, type QuoteForm } from "@/lib/quotation/compute-form";
import { isUnitCode } from "@/lib/quotation/units";
import { stateCodeFromText } from "@/lib/reports/gstr1";
import { computeIrn, docTypeCode, einvoiceFinancialYear, type EinvoiceKind } from "./irn";

/**
 * Builds the e-invoice file (the portal's "Generate IRN" request, schema version 1.1) for one issued invoice or credit note.
 *
 * Field names, lengths and rules follow the government's published sandbox documentation (einv-apisandbox.nic.in). Every figure comes from
 * the same money engine as the PDF; line-level tax is the engine's tax for each rate, shared across that rate's lines to the exact paisa,
 * so the lines always add up to the invoice totals. Nothing here is calculated by AI.
 *
 * Only what the app can do honestly is supported: rupee invoices and credit notes to a buyer who has a GSTIN (B2B), with CGST + SGST or IGST.
 * Anything else is reported as a problem to fix or an unsupported case, never silently guessed.
 */

export interface EinvoiceParty {
  name: string;
  gstin: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  email: string | null;
  phone: string | null;
}

export interface EinvoiceInput {
  kind: EinvoiceKind;
  number: string | null;
  /** YYYY-MM-DD */
  issueDate: string;
  currency: string | null;
  form: QuoteForm;
  seller: EinvoiceParty;
  buyer: EinvoiceParty;
  /** Credit notes: the invoice they adjust. */
  preceding?: { number: string | null; date: string | null };
}

export interface EinvoiceBuild {
  /** Plain advice for each thing that must be fixed first. Empty when the file can be made. */
  problems: string[];
  /** The request body, ready to be saved as a file. Null while there are problems. */
  payload: Record<string, unknown> | null;
  /** The IRN the portal must return for this document. Null while the number, date or GSTIN is missing. */
  expectedIrn: string | null;
  financialYear: string | null;
  /** The invoice total in rupees as a plain decimal ("98648.00"), for cross-checking what the portal returns. */
  total: string | null;
}

const NUMBER_RULE = /^[1-9a-zA-Z][0-9a-zA-Z/-]{0,15}$/;
/** The portal rejects documents dated before this. */
const EARLIEST_DATE = "2025-04-01";
const PIN = /^[1-9][0-9]{5}$/;
const HSN = /^(?!0+$)(\d{4}|\d{6}|\d{8})$/;

const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
const num = (minor: bigint) => Number(toPlainDecimal(minor, "INR"));

/** Splits a long address over the portal's two 100-character lines, at a space. Null when it cannot fit. */
function splitAddress(raw: string | null): { a1: string; a2?: string } | null {
  const a = clean(raw);
  if (!a) return null;
  if (a.length <= 100) return { a1: a };
  const cut = a.lastIndexOf(" ", 100);
  if (cut < 1) return null;
  const rest = a.slice(cut + 1).trim();
  return rest.length >= 3 && rest.length <= 100 ? { a1: a.slice(0, cut), a2: rest } : null;
}

function partyProblems(who: "Your" | "The client's", p: EinvoiceParty, out: string[], opts: { locMax: number }) {
  const here = who === "Your" ? "in Settings" : "on the client's page";
  const name = clean(p.name);
  if (name.length < 3 || name.length > 100) out.push(`${who} name must be 3 to 100 characters (${who === "Your" ? "business name" : "client name"}).`);
  if (!p.gstin || !isValidGstin(p.gstin)) out.push(`${who} GSTIN is missing or not valid. Add it ${here}.`);
  else if (!GST_STATES[stateCodeOf(p.gstin) ?? ""]) out.push(`${who} GSTIN starts with a state code the portal does not know.`);
  if (!splitAddress(p.address)) out.push(`${who} address is missing or too long (up to 200 characters). Add it ${here}.`);
  const city = clean(p.city);
  if (city.length < 3 || city.length > opts.locMax) out.push(`${who} city must be 3 to ${opts.locMax} characters. Add it ${here}.`);
  if (!PIN.test(clean(p.pincode))) out.push(`${who} PIN code must be 6 digits. Add it ${here}.`);
  const typed = stateCodeFromText(p.state);
  const fromGstin = p.gstin ? stateCodeOf(p.gstin) : null;
  if (typed && fromGstin && typed !== fromGstin) out.push(`${who} state (${clean(p.state)}) does not match the first two digits of the GSTIN. Fix one of them ${here}.`);
}

const optionalParty = (p: EinvoiceParty) => {
  const em = clean(p.email);
  let ph = clean(p.phone).replace(/\D/g, "");
  // The portal wants 6 to 12 digits; a leading country code (+91) is dropped so it is the plain number.
  if (ph.length > 12) ph = ph.slice(-10);
  else if (ph.length === 12 && ph.startsWith("91")) ph = ph.slice(2);
  return {
    ...(em.length >= 6 && em.length <= 100 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em) ? { Em: em } : {}),
    ...(ph.length >= 6 ? { Ph: ph } : {}),
  };
};

export function buildEinvoice(input: EinvoiceInput): EinvoiceBuild {
  const problems: string[] = [];
  const kindWord = input.kind === "invoice" ? "invoice" : "credit note";

  if (input.currency !== "INR") problems.push(`E-invoices are for rupee documents. This ${kindWord} is not in rupees, and exports are not supported yet.`);
  const outcome = computeQuoteForm(input.form);
  if (!outcome.ok) problems.push("Some amounts on this document are not valid. Open it and fix the highlighted fields.");
  if (outcome.ok && outcome.input.tax.kind !== "gst_intra" && outcome.input.tax.kind !== "gst_inter") problems.push("GST is switched off on this document. An e-invoice needs CGST + SGST or IGST.");

  const number = clean(input.number);
  if (!number) problems.push(`This ${kindWord} has no number yet. Mark it as Sent to issue it first.`);
  else if (!NUMBER_RULE.test(number)) problems.push(`The number ${number} cannot be used on the portal: at most 16 letters, digits, "/" or "-", and it cannot start with 0, "/" or "-".`);
  if (!isValidIsoDate(input.issueDate)) problems.push("The document date is not valid.");
  else if (input.issueDate < EARLIEST_DATE) problems.push("The portal does not accept documents dated before 1 April 2025.");

  partyProblems("Your", input.seller, problems, { locMax: 50 });
  if (!input.buyer.gstin) problems.push("The client has no GSTIN. E-invoices are only for sales to a business with a GSTIN; other sales do not get an IRN.");
  partyProblems("The client's", input.buyer, problems, { locMax: 100 });

  const sellerState = input.seller.gstin ? stateCodeOf(input.seller.gstin) : null;
  const buyerState = input.buyer.gstin ? stateCodeOf(input.buyer.gstin) : null;
  if (outcome.ok && sellerState && buyerState) {
    const kind = outcome.input.tax.kind;
    if (kind === "gst_intra" && sellerState !== buyerState) problems.push("Tax is CGST + SGST (same state) but the client's GSTIN is in another state. Change the tax to IGST.");
    if (kind === "gst_inter" && sellerState === buyerState) problems.push("Tax is IGST (other state) but the client's GSTIN is in your own state. Change the tax to CGST + SGST.");
  }

  input.form.lines.forEach((l, i) => {
    const label = `Line ${i + 1}${clean(l.description) ? ` (${clean(l.description).slice(0, 24)})` : ""}`;
    const d = clean(l.description);
    if (d.length < 3 || d.length > 300) problems.push(`${label}: the description must be 3 to 300 characters.`);
    const hsn = clean(l.hsn);
    if (!HSN.test(hsn)) problems.push(`${label}: add an HSN or SAC code of 4, 6 or 8 digits.`);
    const unit = clean(l.unit);
    const service = hsn.startsWith("99");
    if (unit && !isUnitCode(unit)) problems.push(`${label}: the unit ${unit} is not a valid unit code.`);
    if (!service && HSN.test(hsn) && !unit) problems.push(`${label}: goods need a unit (for example NOS or KGS).`);
    if (!service && Number(l.quantity) <= 0) problems.push(`${label}: goods need a quantity above zero.`);
  });

  const financialYear = isValidIsoDate(input.issueDate) ? einvoiceFinancialYear(input.issueDate) : null;
  const typ = docTypeCode(input.kind);
  const gstin = input.seller.gstin;
  const expectedIrn = number && NUMBER_RULE.test(number) && financialYear && gstin && isValidGstin(gstin) ? computeIrn(gstin, financialYear, typ, number) : null;
  const total = outcome.ok ? toPlainDecimal(outcome.result.total, "INR") : null;

  if (problems.length > 0 || !outcome.ok) return { problems, payload: null, expectedIrn, financialYear, total };

  // ---- The figures. Per line: its share of the discount, then its share of the engine's tax for its rate. ----
  const { result } = outcome;
  const tax = outcome.input.tax as { kind: "gst_intra" | "gst_inter"; rateBps: number };
  const lineAmounts = result.lines.map((l) => l.amount);
  const discountShare = shareDiscount(lineAmounts, result.discount);
  const taxable = lineAmounts.map((a, i) => a - discountShare[i]);
  const rates = outcome.input.lines.map((l) => l.rateBps ?? tax.rateBps);

  const cgst: bigint[] = lineAmounts.map(() => 0n);
  const sgst: bigint[] = lineAmounts.map(() => 0n);
  const igst: bigint[] = lineAmounts.map(() => 0n);
  let taxSum = 0n;
  for (const rate of new Set(rates)) {
    const idx = rates.map((r, i) => (r === rate ? i : -1)).filter((i) => i >= 0);
    const groupTaxable = idx.reduce((a, i) => a + taxable[i], 0n);
    // The engine leaves out a rate that has nothing to tax; so do we.
    const groupTax = groupTaxable > 0n ? divRoundHalfUp(groupTaxable * BigInt(rate), 10_000n) : 0n;
    taxSum += groupTax;
    const weights = idx.map((i) => taxable[i]);
    if (tax.kind === "gst_intra") {
      const c = groupTax / 2n;
      const cs = shareDiscount(weights, c);
      const ss = shareDiscount(weights, groupTax - c);
      idx.forEach((i, k) => { cgst[i] = cs[k]; sgst[i] = ss[k]; });
    } else {
      const is = shareDiscount(weights, groupTax);
      idx.forEach((i, k) => { igst[i] = is[k]; });
    }
  }
  if (taxSum !== result.taxTotal) {
    return { problems: ["The line-by-line tax does not add up to the invoice tax. This should not happen; please report it."], payload: null, expectedIrn, financialYear, total };
  }

  const items = input.form.lines.map((l, i) => {
    const hsn = clean(l.hsn);
    const unit = clean(l.unit);
    const itemTax = cgst[i] + sgst[i] + igst[i];
    const qty = Number(l.quantity);
    return {
      SlNo: String(i + 1),
      PrdDesc: clean(l.description),
      IsServc: hsn.startsWith("99") ? "Y" : "N",
      HsnCd: hsn,
      ...(qty > 0 ? { Qty: qty } : {}),
      ...(unit ? { Unit: unit } : {}),
      UnitPrice: num(outcome.input.lines[i].unitPrice),
      TotAmt: num(lineAmounts[i]),
      ...(discountShare[i] > 0n ? { Discount: num(discountShare[i]) } : {}),
      AssAmt: num(taxable[i]),
      GstRt: rates[i] / 100,
      ...(tax.kind === "gst_intra" ? { CgstAmt: num(cgst[i]), SgstAmt: num(sgst[i]) } : { IgstAmt: num(igst[i]) }),
      TotItemVal: num(taxable[i] + itemTax),
    };
  });

  const sellerAddr = splitAddress(input.seller.address)!;
  const buyerAddr = splitAddress(input.buyer.address)!;
  const sum = (xs: bigint[]) => xs.reduce((a, b) => a + b, 0n);

  const payload: Record<string, unknown> = {
    Version: "1.1",
    TranDtls: { TaxSch: "GST", SupTyp: "B2B", RegRev: "N", IgstOnIntra: "N" },
    DocDtls: { Typ: typ, No: number, Dt: formatSlash(input.issueDate) },
    SellerDtls: {
      Gstin: input.seller.gstin,
      LglNm: clean(input.seller.name),
      Addr1: sellerAddr.a1,
      ...(sellerAddr.a2 ? { Addr2: sellerAddr.a2 } : {}),
      Loc: clean(input.seller.city),
      Pin: Number(clean(input.seller.pincode)),
      Stcd: sellerState,
      ...optionalParty(input.seller),
    },
    BuyerDtls: {
      Gstin: input.buyer.gstin,
      LglNm: clean(input.buyer.name),
      Pos: buyerState,
      Addr1: buyerAddr.a1,
      ...(buyerAddr.a2 ? { Addr2: buyerAddr.a2 } : {}),
      Loc: clean(input.buyer.city),
      Pin: Number(clean(input.buyer.pincode)),
      Stcd: buyerState,
      ...optionalParty(input.buyer),
    },
    ItemList: items,
    ValDtls: {
      AssVal: num(result.taxable),
      ...(tax.kind === "gst_intra" ? { CgstVal: num(sum(cgst)), SgstVal: num(sum(sgst)) } : { IgstVal: num(sum(igst)) }),
      TotInvVal: num(result.total),
    },
  };
  if (input.kind === "credit_note" && input.preceding?.number && input.preceding.date && isValidIsoDate(input.preceding.date)) {
    payload.RefDtls = { PrecDocDtls: [{ InvNo: clean(input.preceding.number), InvDt: formatSlash(input.preceding.date) }] };
  }
  return { problems: [], payload, expectedIrn, financialYear, total };
}

/** 2026-12-29 -> 29/12/2026, the portal's date format. */
export function formatSlash(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

/** The file the owner uploads on the portal: a list holding this one document, as the bulk upload expects. */
export function einvoiceFileText(payload: Record<string, unknown>): string {
  return JSON.stringify([payload], null, 2);
}
