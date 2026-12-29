import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { formatMoney } from "@/lib/money";
import { SellerBlock, pdfAccent, type SellerInfo } from "./seller";

export interface ReceiptPdfData {
  seller: SellerInfo;
  clientName: string;
  clientDetails?: string[];
  receiptNumber: string;
  /** Already formatted, e.g. "24 Dec 2026". */
  paidOn: string;
  methodLabel: string;
  note?: string;
  currency: string;
  amount: bigint;
  amountInWords?: string;
  invoiceNumber?: string | null;
  invoiceTotal: bigint;
  /** What is still owed on the invoice after this payment. */
  balanceAfter: bigint;
}

const C = { ink: "#17140F", ink2: "#4F4A42", ink3: "#6F695F", indigo: "#1D2124", border: "#DDD6C8", canvas: "#F5F1EA" };

const s = StyleSheet.create({
  page: { fontFamily: "Inter", fontSize: 10, color: C.ink, paddingTop: 48, paddingBottom: 64, paddingHorizontal: 48 },
  head: { flexDirection: "row", justifyContent: "space-between", borderBottomWidth: 2, borderBottomColor: C.ink, paddingBottom: 18 },
  label: { fontSize: 22, fontWeight: 700, color: C.indigo, textAlign: "right" },
  meta: { fontSize: 9, color: C.ink2, textAlign: "right", marginTop: 4, lineHeight: 1.5 },
  small: { fontSize: 8, color: C.ink3, textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 4, fontWeight: 600 },
  block: { marginTop: 22 },
  name: { fontSize: 12, fontWeight: 600 },
  detail: { fontSize: 9, color: C.ink2, lineHeight: 1.5, marginTop: 1 },
  box: { marginTop: 24, borderWidth: 1, borderColor: C.border, backgroundColor: C.canvas, borderRadius: 6, padding: 16 },
  big: { fontSize: 22, fontWeight: 700, marginTop: 2 },
  row: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 4, color: C.ink2 },
  footer: { position: "absolute", bottom: 28, left: 48, right: 48, flexDirection: "row", justifyContent: "space-between", fontSize: 8, color: C.ink3, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 8 },
});

function Money({ value, currency, bold = false }: { value: bigint; currency: string; bold?: boolean }) {
  const text = formatMoney(value, currency);
  const m = /^(-?)(\D*)(.*)$/.exec(text)!;
  const weight = bold ? 700 : undefined;
  return (
    <Text style={{ fontWeight: weight }}>
      {m[1]}
      <Text style={{ fontFamily: "InterSymbol", fontWeight: weight }}>{m[2]}</Text>
      {m[3]}
    </Text>
  );
}

/** A receipt for one payment received against an invoice. */
export function ReceiptPdf({ data }: { data: ReceiptPdfData }) {
  const c = data.currency;
  return (
    <Document title={`Receipt ${data.receiptNumber}`} author={data.seller.name} creator="QuoteCraft AI">
      <Page size="A4" style={s.page}>
        <View style={[s.head, { borderBottomColor: pdfAccent(data.seller) }]}>
          <SellerBlock seller={data.seller} />
          <View>
            <Text style={[s.label, { color: pdfAccent(data.seller) }]}>Payment receipt</Text>
            <Text style={s.meta}>{[`No. ${data.receiptNumber}`, `Date ${data.paidOn}`].join("\n")}</Text>
          </View>
        </View>

        <View style={s.block}>
          <Text style={s.small}>Received from</Text>
          <Text style={s.name}>{data.clientName}</Text>
          {(data.clientDetails ?? []).map((line, i) => (
            <Text key={i} style={s.detail}>{line}</Text>
          ))}
        </View>

        <View style={s.box}>
          <Text style={s.small}>Amount received</Text>
          <View style={s.big}><Money value={data.amount} currency={c} bold /></View>
          {data.amountInWords ? <Text style={[s.detail, { marginTop: 6 }]}>{data.amountInWords}</Text> : null}
        </View>

        <View style={{ marginTop: 18 }}>
          <View style={s.row}><Text>Paid by</Text><Text>{data.methodLabel}</Text></View>
          {data.invoiceNumber ? <View style={s.row}><Text>Against invoice</Text><Text>{data.invoiceNumber}</Text></View> : null}
          <View style={s.row}><Text>Invoice total</Text><Money value={data.invoiceTotal} currency={c} /></View>
          <View style={s.row}><Text>Balance due after this payment</Text><Money value={data.balanceAfter} currency={c} bold /></View>
          {data.note ? <View style={s.row}><Text>Note</Text><Text>{data.note}</Text></View> : null}
        </View>

        <Text style={[s.detail, { marginTop: 24 }]}>Thank you. This receipt confirms the payment above only.</Text>

        <View style={s.footer} fixed>
          <Text>{data.seller.name}</Text>
          <Text>{data.receiptNumber}</Text>
        </View>
      </Page>
    </Document>
  );
}
