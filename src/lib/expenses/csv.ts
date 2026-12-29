import { expenseCategories, type ExpenseCategory } from "@/db/schema/expenses";
import { toPlainDecimal } from "@/lib/money";
import { paymentMethodLabels } from "@/lib/payments/schemas";
import { money, parseRange, textCell } from "@/lib/reports/gst-register";
import { categoryLabels } from "./categories";
import type { ExpenseFilter, ExpenseRow } from "./repo";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Reads from, to, category and client from a URL, ignoring anything that is not valid (never throws). */
export function parseExpenseFilter(q: URLSearchParams, today: string): ExpenseFilter {
  const { from, to } = parseRange(q.get("from"), q.get("to"), today);
  const cat = q.get("category") ?? "";
  const client = q.get("client") ?? "";
  return {
    from,
    to,
    category: (expenseCategories as readonly string[]).includes(cat) ? (cat as ExpenseCategory) : null,
    clientId: UUID.test(client) ? client : null,
  };
}

/** The expense list as a CSV file. Amounts are plain rupees; free text is made safe against spreadsheet formulas. */
export function expensesCsv(rows: ExpenseRow[]): string {
  const head = ["Date", "Category", "Vendor", "Vendor GSTIN", "Bill number", "Paid by", "Amount", "GST included", "Client", "Note", "Billed as"];
  const lines = [head.join(",")];
  let amount = 0n;
  let gst = 0n;
  for (const r of rows) {
    amount += r.amountMinor;
    gst += r.gstMinor;
    lines.push(
      [r.spentOn, textCell(categoryLabels[r.category]), textCell(r.vendor), textCell(r.vendorGstin ?? ""), textCell(r.billNumber), paymentMethodLabels[r.method], money(r.amountMinor), money(r.gstMinor), textCell(r.clientName ?? ""), textCell(r.note), r.originalCurrency && r.originalMinor !== null ? `${r.originalCurrency} ${toPlainDecimal(r.originalMinor, r.originalCurrency)}` : ""].join(","),
    );
  }
  lines.push(["", "", "", "", "", "Total", money(amount), money(gst), "", "", ""].join(","));
  return "﻿" + lines.join("\r\n") + "\r\n";
}
