import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { formatMoney, percentLabel, type QuoteResult } from "@/lib/money";
import { SellerBlock, type SellerInfo } from "./seller";

export interface QuotationPdfData {
  seller: SellerInfo;
  clientName: string;
  /** Address, GSTIN and contact lines of a saved client (empty when the client is not saved). */
  clientDetails?: string[];
  title: string;
  notes: string;
  /** e.g. QT-2026-0007. Only present once the quotation has been saved. */
  number?: string;
  currency: string;
  issueDate: string; // already formatted for display
  validUntil?: string; // omitted when the quotation has no expiry
  /** HSN/SAC is printed only when a line has one. The GST column only when `perLineRates` is true (then every line carries its effective rate). */
  lines: { description: string; hsn?: string; rateBps?: number; quantity: string; unitPrice: bigint; amount: bigint }[];
  perLineRates?: boolean;
  result: QuoteResult;
}

const C = {
  ink: "#0B1020",
  ink2: "#475069",
  ink3: "#7A8299",
  indigo: "#4F46E5",
  border: "#E3E6F0",
  canvas: "#F7F8FC",
};

const s = StyleSheet.create({
  page: { fontFamily: "Inter", fontSize: 10, color: C.ink, paddingTop: 48, paddingBottom: 64, paddingHorizontal: 48 },
  head: { flexDirection: "row", justifyContent: "space-between", borderBottomWidth: 2, borderBottomColor: C.ink, paddingBottom: 18 },
  docLabel: { fontSize: 22, fontWeight: 700, color: C.indigo, textAlign: "right" },
  meta: { fontSize: 9, color: C.ink2, textAlign: "right", marginTop: 4, lineHeight: 1.5 },
  parties: { marginTop: 22, marginBottom: 6 },
  small: { fontSize: 8, color: C.ink3, textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 4, fontWeight: 600 },
  clientName: { fontSize: 12, fontWeight: 600 },
  clientDetail: { fontSize: 9, color: C.ink2, lineHeight: 1.5, marginTop: 1 },
  title: { fontSize: 13, fontWeight: 700, marginTop: 18, marginBottom: 8 },
  thead: { flexDirection: "row", backgroundColor: C.canvas, paddingVertical: 7, paddingHorizontal: 8, fontSize: 8, color: C.ink3, fontWeight: 600 },
  row: { flexDirection: "row", paddingVertical: 8, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: C.border },
  cDesc: { flex: 1, paddingRight: 8 },
  cHsn: { width: 52, paddingRight: 6, fontSize: 9 },
  cGst: { width: 36, textAlign: "right", fontSize: 9 },
  cQty: { width: 48, textAlign: "right" },
  cRate: { width: 86, textAlign: "right" },
  cAmt: { width: 92, textAlign: "right" },
  totals: { marginTop: 14, alignSelf: "flex-end", width: 250 },
  tRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 3, color: C.ink2 },
  grand: { flexDirection: "row", justifyContent: "space-between", borderTopWidth: 2, borderTopColor: C.ink, marginTop: 6, paddingTop: 8, fontSize: 13, fontWeight: 700, color: C.ink },
  notesBox: { marginTop: 26 },
  notes: { fontSize: 9, color: C.ink2, lineHeight: 1.5 },
  footer: { position: "absolute", bottom: 28, left: 48, right: 48, flexDirection: "row", justifyContent: "space-between", fontSize: 8, color: C.ink3, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 8 },
});

/** Renders money with the currency sign in the symbol font, digits in Inter. */
function Money({ value, currency, minus = false, bold = false }: { value: bigint; currency: string; minus?: boolean; bold?: boolean }) {
  const text = formatMoney(value, currency);
  const m = /^(-?)(\D*)(.*)$/.exec(text)!;
  const weight = bold ? 700 : undefined;
  return (
    <Text style={{ fontWeight: weight }}>
      {minus ? "\u2212" : m[1]}
      <Text style={{ fontFamily: "InterSymbol", fontWeight: weight }}>{m[2]}</Text>
      {m[3]}
    </Text>
  );
}

export function QuotationPdf({ data }: { data: QuotationPdfData }) {
  const { result, currency } = data;
  const showHsn = data.lines.some((l) => l.hsn);
  const showRate = !!data.perLineRates;
  return (
    <Document title={data.title || "Quotation"} author={data.seller.name} creator="QuoteCraft AI">
      <Page size="A4" style={s.page}>
        <View style={s.head}>
          <SellerBlock seller={data.seller} />
          <View>
            <Text style={s.docLabel}>Quotation</Text>
            <Text style={s.meta}>
              {[data.number ? `No. ${data.number}` : null, `Issued ${data.issueDate}`, data.validUntil ? `Valid until ${data.validUntil}` : null]
                .filter(Boolean)
                .join("\n")}
            </Text>
          </View>
        </View>

        <View style={s.parties}>
          <Text style={s.small}>Prepared for</Text>
          <Text style={s.clientName}>{data.clientName}</Text>
          {(data.clientDetails ?? []).map((line, i) => (
            <Text key={i} style={s.clientDetail}>{line}</Text>
          ))}
        </View>

        {data.title ? <Text style={s.title}>{data.title}</Text> : null}

        <View style={s.thead}>
          <Text style={s.cDesc}>DESCRIPTION</Text>
          {showHsn && <Text style={s.cHsn}>HSN/SAC</Text>}
          <Text style={s.cQty}>QTY</Text>
          {showRate && <Text style={s.cGst}>GST</Text>}
          <Text style={s.cRate}>RATE</Text>
          <Text style={s.cAmt}>AMOUNT</Text>
        </View>
        {data.lines.map((l, i) => (
          <View key={i} style={s.row} wrap={false}>
            <Text style={s.cDesc}>{l.description || "—"}</Text>
            {showHsn && <Text style={s.cHsn}>{l.hsn ?? ""}</Text>}
            <Text style={s.cQty}>{l.quantity}</Text>
            {showRate && <Text style={s.cGst}>{l.rateBps === undefined ? "" : `${percentLabel(l.rateBps)}%`}</Text>}
            <View style={s.cRate}><Money value={l.unitPrice} currency={currency} /></View>
            <View style={s.cAmt}><Money value={l.amount} currency={currency} /></View>
          </View>
        ))}

        <View style={s.totals} wrap={false}>
          <View style={s.tRow}><Text>Subtotal</Text><Money value={result.subtotal} currency={currency} /></View>
          {result.discount > 0n && (
            <View style={s.tRow}><Text>Discount</Text><Money value={result.discount} currency={currency} minus /></View>
          )}
          <View style={s.tRow}><Text>Taxable amount</Text><Money value={result.taxable} currency={currency} /></View>
          {result.taxLines.map((t) => (
            <View key={t.label} style={s.tRow}><Text>{t.label}</Text><Money value={t.amount} currency={currency} /></View>
          ))}
          <View style={s.grand}><Text>Total</Text><Money value={result.total} currency={currency} bold /></View>
        </View>

        {data.notes ? (
          <View style={s.notesBox} wrap={false}>
            <Text style={s.small}>Notes</Text>
            <Text style={s.notes}>{data.notes}</Text>
          </View>
        ) : null}

        {data.seller.paymentDetails ? (
          <View style={s.notesBox} wrap={false}>
            <Text style={s.small}>Payment details</Text>
            <Text style={s.notes}>{data.seller.paymentDetails}</Text>
          </View>
        ) : null}

        {data.seller.terms ? (
          <View style={s.notesBox} wrap={false}>
            <Text style={s.small}>Terms and conditions</Text>
            <Text style={s.notes}>{data.seller.terms}</Text>
          </View>
        ) : null}

        <View style={s.footer} fixed>
          <Text>{data.seller.name}</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}
