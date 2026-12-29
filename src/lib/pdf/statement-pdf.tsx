import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { formatMoney } from "@/lib/money";
import type { Statement } from "@/lib/statements/statement";
import { SellerBlock, pdfAccent, type SellerInfo } from "./seller";

export interface StatementPdfData {
  seller: SellerInfo;
  clientName: string;
  clientDetails?: string[];
  statement: Statement;
  /** Already formatted, e.g. "1 Apr 2026". Dates for each line are formatted by the caller too. */
  fromLabel: string;
  toLabel: string;
  generatedLabel: string;
  lines: { dateLabel: string; ref: string; detail: string; kindLabel: string; debit: bigint; credit: bigint; balance: bigint }[];
  outstanding: { number: string; issueLabel: string; dueLabel: string; daysOverdue: number; balance: bigint }[];
}

const C = { ink: "#17140F", ink2: "#4F4A42", ink3: "#6F695F", indigo: "#1D2124", border: "#DDD6C8", canvas: "#F5F1EA", danger: "#9B1C1C" };

const s = StyleSheet.create({
  page: { fontFamily: "Inter", fontSize: 9, color: C.ink, paddingTop: 44, paddingBottom: 60, paddingHorizontal: 40 },
  head: { flexDirection: "row", justifyContent: "space-between", borderBottomWidth: 2, borderBottomColor: C.ink, paddingBottom: 16 },
  label: { fontSize: 20, fontWeight: 700, color: C.indigo, textAlign: "right" },
  meta: { fontSize: 9, color: C.ink2, textAlign: "right", marginTop: 4, lineHeight: 1.5 },
  small: { fontSize: 8, color: C.ink3, textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 4, fontWeight: 600 },
  name: { fontSize: 12, fontWeight: 600 },
  detail: { fontSize: 9, color: C.ink2, lineHeight: 1.5, marginTop: 1 },
  summary: { flexDirection: "row", marginTop: 18, borderWidth: 1, borderColor: C.border, backgroundColor: C.canvas, borderRadius: 6 },
  cell: { flex: 1, padding: 10 },
  h2: { fontSize: 11, fontWeight: 700, marginTop: 20, marginBottom: 6 },
  th: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: C.ink, paddingVertical: 5, fontSize: 8, fontWeight: 600, color: C.ink2 },
  tr: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: C.border, paddingVertical: 5 },
  right: { textAlign: "right" },
  footer: { position: "absolute", bottom: 26, left: 40, right: 40, flexDirection: "row", justifyContent: "space-between", fontSize: 8, color: C.ink3, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 8 },
});

/** Money with the rupee sign set in the symbol font. */
function Money({ value, currency, bold = false, style }: { value: bigint; currency: string; bold?: boolean; style?: { width?: string; textAlign?: "right"; fontSize?: number } }) {
  const text = formatMoney(value, currency);
  const m = /^(-?)(\D*)(.*)$/.exec(text)!;
  const weight = bold ? 700 : undefined;
  return (
    <Text style={{ fontWeight: weight, ...style }}>
      {m[1]}
      <Text style={{ fontFamily: "InterSymbol", fontWeight: weight }}>{m[2]}</Text>
      {m[3]}
    </Text>
  );
}

const W = { date: "13%", ref: "17%", detail: "27%", money: "14.3%" };

/** A statement of account for one client: opening balance, every invoice, credit note and payment, closing balance, and what is outstanding. */
export function StatementPdf({ data }: { data: StatementPdfData }) {
  const st = data.statement;
  const c = st.currency;
  const a = st.aging;
  const aging: [string, bigint][] = [["Not yet due", a.notDue], ["1 to 30 days", a.d1to30], ["31 to 60 days", a.d31to60], ["61 to 90 days", a.d61to90], ["Over 90 days", a.over90]];
  return (
    <Document title={`Statement ${data.clientName}`} author={data.seller.name} creator="QuoteCraft AI">
      <Page size="A4" style={s.page}>
        <View style={[s.head, { borderBottomColor: pdfAccent(data.seller) }]}>
          <SellerBlock seller={data.seller} />
          <View>
            <Text style={[s.label, { color: pdfAccent(data.seller) }]}>Statement of account</Text>
            <Text style={s.meta}>{[`${data.fromLabel} to ${data.toLabel}`, `Prepared ${data.generatedLabel}`, `All amounts in ${c}`].join("\n")}</Text>
          </View>
        </View>

        <View style={{ marginTop: 18 }}>
          <Text style={s.small}>Statement for</Text>
          <Text style={s.name}>{data.clientName}</Text>
          {(data.clientDetails ?? []).map((line, i) => (
            <Text key={i} style={s.detail}>{line}</Text>
          ))}
        </View>

        <View style={s.summary} wrap={false}>
          {[
            ["Opening balance", st.opening, false],
            ["Invoiced", st.invoiced, false],
            ["Credit notes", st.creditedNotes, false],
            ["Payments received", st.received, false],
            ["Balance due", st.closing, true],
          ].map(([label, value, strong]) => (
            <View key={label as string} style={s.cell}>
              <Text style={s.small}>{label as string}</Text>
              <Money value={value as bigint} currency={c} bold={strong as boolean} style={{ fontSize: strong ? 11 : 9.5 }} />
            </View>
          ))}
        </View>

        <Text style={s.h2}>Transactions</Text>
        <View style={s.th} fixed>
          <Text style={{ width: W.date }}>Date</Text>
          <Text style={{ width: W.ref }}>Document</Text>
          <Text style={{ width: W.detail }}>Details</Text>
          <Text style={[{ width: W.money }, s.right]}>Billed</Text>
          <Text style={[{ width: W.money }, s.right]}>Paid or credited</Text>
          <Text style={[{ width: W.money }, s.right]}>Balance</Text>
        </View>
        <View style={s.tr} wrap={false}>
          <Text style={{ width: W.date }}>{data.fromLabel}</Text>
          <Text style={{ width: "44%", color: C.ink2 }}>Opening balance</Text>
          <Text style={{ width: W.money }} />
          <Text style={{ width: W.money }} />
          <Money value={st.opening} currency={c} style={{ width: W.money, textAlign: "right" }} />
        </View>
        {data.lines.length === 0 ? (
          <View style={s.tr}><Text style={{ color: C.ink2 }}>Nothing was billed, credited or paid in this period.</Text></View>
        ) : (
          data.lines.map((l, i) => (
            <View key={i} style={s.tr} wrap={false}>
              <Text style={{ width: W.date }}>{l.dateLabel}</Text>
              <View style={{ width: W.ref }}>
                <Text>{l.ref || "No number"}</Text>
                <Text style={{ fontSize: 7.5, color: C.ink3 }}>{l.kindLabel}</Text>
              </View>
              <Text style={{ width: W.detail, color: C.ink2, paddingRight: 6 }}>{l.detail}</Text>
              {l.debit > 0n ? <Money value={l.debit} currency={c} style={{ width: W.money, textAlign: "right" }} /> : <Text style={{ width: W.money }} />}
              {l.credit > 0n ? <Money value={l.credit} currency={c} style={{ width: W.money, textAlign: "right" }} /> : <Text style={{ width: W.money }} />}
              <Money value={l.balance} currency={c} bold style={{ width: W.money, textAlign: "right" }} />
            </View>
          ))
        )}
        <View style={[s.tr, { borderBottomWidth: 0, borderTopWidth: 1, borderTopColor: C.ink }]} wrap={false}>
          <Text style={{ width: "57%", fontWeight: 700 }}>Balance due on {data.toLabel}</Text>
          <Text style={{ width: W.money }} />
          <Text style={{ width: W.money }} />
          <Money value={st.closing} currency={c} bold style={{ width: W.money, textAlign: "right" }} />
        </View>

        {data.outstanding.length > 0 && (
          <View wrap={false}>
            <Text style={s.h2}>Unpaid invoices</Text>
            <View style={s.th}>
              <Text style={{ width: "24%" }}>Invoice</Text>
              <Text style={{ width: "20%" }}>Dated</Text>
              <Text style={{ width: "20%" }}>Due</Text>
              <Text style={{ width: "16%" }}>Days late</Text>
              <Text style={[{ width: "20%" }, s.right]}>Owed</Text>
            </View>
            {data.outstanding.map((o, i) => (
              <View key={i} style={s.tr}>
                <Text style={{ width: "24%" }}>{o.number || "No number"}</Text>
                <Text style={{ width: "20%" }}>{o.issueLabel}</Text>
                <Text style={{ width: "20%" }}>{o.dueLabel}</Text>
                <Text style={{ width: "16%", color: o.daysOverdue > 0 ? C.danger : C.ink2 }}>{o.daysOverdue > 0 ? `${o.daysOverdue} days` : "–"}</Text>
                <Money value={o.balance} currency={c} style={{ width: "20%", textAlign: "right" }} />
              </View>
            ))}
            <View style={{ flexDirection: "row", marginTop: 12 }}>
              {aging.map(([label, v]) => (
                <View key={label} style={{ flex: 1 }}>
                  <Text style={s.small}>{label}</Text>
                  <Money value={v} currency={c} />
                </View>
              ))}
            </View>
          </View>
        )}

        <Text style={[s.detail, { marginTop: 20 }]}>
          This statement lists issued invoices, credit notes and payments received for the period shown. If anything looks different from your records, please tell us.
        </Text>

        <View style={s.footer} fixed>
          <Text>{data.seller.name}</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}
