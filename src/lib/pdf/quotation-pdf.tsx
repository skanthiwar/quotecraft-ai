import { Document, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { formatMoney, percentLabel, type QuoteResult } from "@/lib/money";
import { SellerBlock, pdfAccent, type SellerInfo } from "./seller";

export interface QuotationPdfData {
  seller: SellerInfo;
  clientName: string;
  /** Address, GSTIN and contact lines of a saved client (empty when the client is not saved). */
  clientDetails?: string[];
  title: string;
  notes: string;
  /** "quotation" (default) or "invoice". Changes the heading, the date wording and who the document is addressed to. */
  kind?: "quotation" | "invoice" | "credit_note";
  /** The big heading: "Quotation", "Tax invoice" or "Invoice". */
  docLabel?: string;
  /** Invoices: printed under the title, e.g. "Quotation QT-2026-0007". */
  reference?: string;
  /** Invoices: the state the supply is made in, from the client's GSTIN, e.g. "Maharashtra (27)". */
  placeOfSupply?: string;
  /** e.g. QT-2026-0007. Only present once the document has been saved. */
  number?: string;
  currency: string;
  issueDate: string; // already formatted for display
  validUntil?: string; // quotation: expiry; invoice: due date. Omitted when there is none
  /** HSN/SAC is printed only when a line has one. The GST column only when `perLineRates` is true (then every line carries its effective rate). */
  lines: { description: string; hsn?: string; /** A GST unit code such as NOS or KGS, printed under the quantity. */ unit?: string; rateBps?: number; quantity: string; unitPrice: bigint; amount: bigint }[];
  /** Invoices in rupees: the total written out, e.g. "Rupees One Lakh Only". Computed by the server from the total. */
  amountInWords?: string;
  /** Foreign-currency documents: the owner's tax wording (e.g. export under LUT), printed under the totals. */
  taxNote?: string;
  /** Foreign-currency documents with a rate typed by the owner: the rupee value, with the rate it used. */
  inrLine?: string;
  /** Invoices: money received so far. When above zero the totals end with "Payments received" and "Balance due". */
  paidMinor?: bigint;
  /** Invoices: value of issued credit notes against it. */
  creditedMinor?: bigint;
  perLineRates?: boolean;
  /** Unpaid rupee invoices whose owner saved a UPI ID: a scannable pay QR. The amount in it is the balance WHEN THIS PDF WAS MADE, and the page says so. */
  upiPay?: { png: Buffer; upiId: string; amountMinor: bigint; asOf: string };
  /** Invoices and credit notes registered on the e-invoice portal: the IRN, the acknowledgement and the portal's signed QR code (a PNG of it). */
  einvoice?: { png: Buffer; irn: string; ackNo: string; ackDate: string };
  /** Quotations the client accepted online: who, when, and the total they accepted. Printed after the totals. */
  accepted?: { name: string; date: string; total?: string; editedAfter?: boolean };
  result: QuoteResult;
}

const C = {
  ink: "#17140F",
  ink2: "#4F4A42",
  ink3: "#6F695F",
  indigo: "#1D2124",
  border: "#DDD6C8",
  canvas: "#F5F1EA",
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
  cQty: { width: 52, textAlign: "right" },
  cUnit: { fontSize: 7, color: C.ink3, marginTop: 1, textAlign: "right" },
  cRate: { width: 86, textAlign: "right" },
  cAmt: { width: 92, textAlign: "right" },
  totals: { marginTop: 14, alignSelf: "flex-end", width: 250 },
  tRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 3, color: C.ink2 },
  grand: { flexDirection: "row", justifyContent: "space-between", borderTopWidth: 2, borderTopColor: C.ink, marginTop: 6, paddingTop: 8, fontSize: 13, fontWeight: 700, color: C.ink },
  notesBox: { marginTop: 26 },
  upiBox: { marginTop: 22, flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: C.border, borderRadius: 6, padding: 10 },
  upiQr: { width: 86, height: 86, marginRight: 14 },
  notes: { fontSize: 9, color: C.ink2, lineHeight: 1.5 },
  footer: { position: "absolute", bottom: 28, left: 48, right: 48, flexDirection: "row", justifyContent: "space-between", fontSize: 8, color: C.ink3, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 8 },
});

/** Free text that may contain the rupee sign: the sign is drawn in the symbol font (Inter has no glyph for it). */
function WithRupee({ text }: { text: string }) {
  return (
    <>
      {text.split("₹").flatMap((part, i) => (i === 0 ? [part] : [<Text key={i} style={{ fontFamily: "InterSymbol" }}>₹</Text>, part]))}
    </>
  );
}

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
  // Invoices and credit notes read as billing documents: "Date", "Bill to".
  const isInvoice = data.kind === "invoice" || data.kind === "credit_note";
  return (
    <Document title={data.title || "Quotation"} author={data.seller.name} creator="QuoteCraft AI">
      <Page size="A4" style={s.page}>
        <View style={[s.head, { borderBottomColor: pdfAccent(data.seller) }]}>
          <SellerBlock seller={data.seller} />
          <View>
            <Text style={[s.docLabel, { color: pdfAccent(data.seller) }]}>{data.docLabel ?? "Quotation"}</Text>
            <Text style={s.meta}>
              {[
                data.number ? `No. ${data.number}` : null,
                isInvoice ? `Date ${data.issueDate}` : `Issued ${data.issueDate}`,
                data.validUntil ? `${isInvoice ? "Due" : "Valid until"} ${data.validUntil}` : null,
              ]
                .filter(Boolean)
                .join("\n")}
            </Text>
          </View>
        </View>

        <View style={s.parties}>
          <Text style={s.small}>{isInvoice ? "Bill to" : "Prepared for"}</Text>
          <Text style={s.clientName}>{data.clientName}</Text>
          {(data.clientDetails ?? []).map((line, i) => (
            <Text key={i} style={s.clientDetail}>{line}</Text>
          ))}
        </View>

        {data.placeOfSupply ? <Text style={s.clientDetail}>Place of supply: {data.placeOfSupply}</Text> : null}

        {data.title ? <Text style={s.title}>{data.title}</Text> : null}
        {data.reference ? <Text style={[s.clientDetail, { marginTop: -4, marginBottom: 8 }]}>Ref: {data.reference}</Text> : null}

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
            <View style={s.cQty}>
              <Text style={{ textAlign: "right" }}>{l.quantity}</Text>
              {l.unit ? <Text style={s.cUnit}>{l.unit}</Text> : null}
            </View>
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
          {(data.paidMinor ?? 0n) + (data.creditedMinor ?? 0n) > 0n ? (
            <>
              {data.creditedMinor && data.creditedMinor > 0n ? (
                <View style={[s.tRow, { marginTop: 4 }]}><Text>Credit notes</Text><Money value={data.creditedMinor} currency={currency} minus /></View>
              ) : null}
              {data.paidMinor && data.paidMinor > 0n ? (
                <View style={[s.tRow, { marginTop: 4 }]}><Text>Payments received</Text><Money value={data.paidMinor} currency={currency} minus /></View>
              ) : null}
              <View style={[s.tRow, { fontWeight: 700, color: C.ink }]}>
                <Text style={{ fontWeight: 700 }}>Balance due</Text>
                <Money
                  value={result.total > (data.paidMinor ?? 0n) + (data.creditedMinor ?? 0n) ? result.total - (data.paidMinor ?? 0n) - (data.creditedMinor ?? 0n) : 0n}
                  currency={currency}
                  bold
                />
              </View>
            </>
          ) : null}
        </View>

        {data.accepted ? (
          <View style={{ marginTop: 14, padding: 10, borderWidth: 1, borderColor: pdfAccent(data.seller), backgroundColor: C.canvas }} wrap={false}>
            <Text style={[s.small, { color: pdfAccent(data.seller) }]}>Accepted</Text>
            <Text style={{ fontSize: 10, fontWeight: 600 }}>Accepted online by {data.accepted.name} on {data.accepted.date}</Text>
            {data.accepted.total ? <Text style={s.notes}>Total accepted: {data.accepted.total}</Text> : null}
            {data.accepted.editedAfter ? <Text style={[s.notes, { marginTop: 3 }]}>This quotation was edited after it was accepted. The figures above are the current ones.</Text> : null}
            <Text style={[s.notes, { marginTop: 3, color: C.ink3 }]}>The name is as typed by the client on the shared page.</Text>
          </View>
        ) : null}

        {data.taxNote || data.inrLine ? (
          <View style={{ marginTop: 10 }} wrap={false}>
            {data.inrLine ? <Text style={s.notes}><WithRupee text={data.inrLine} /></Text> : null}
            {data.taxNote ? <Text style={[s.notes, data.inrLine ? { marginTop: 3 } : {}]}><WithRupee text={data.taxNote} /></Text> : null}
          </View>
        ) : null}

        {data.amountInWords ? (
          <View style={{ marginTop: 10 }} wrap={false}>
            <Text style={s.small}>Amount in words</Text>
            <Text style={s.notes}>{data.amountInWords}</Text>
          </View>
        ) : null}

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

        {data.einvoice ? (
          <View style={s.upiBox} wrap={false}>
            {/* eslint-disable-next-line jsx-a11y/alt-text */}
            <Image src={{ data: data.einvoice.png, format: "png" }} style={{ width: 110, height: 110, marginRight: 14 }} />
            <View style={{ flex: 1 }}>
              <Text style={s.small}>E-invoice</Text>
              <Text style={s.notes}>IRN: {data.einvoice.irn}</Text>
              <Text style={[s.notes, { marginTop: 3 }]}>Acknowledgement no. {data.einvoice.ackNo}, {data.einvoice.ackDate}</Text>
              <Text style={[s.notes, { marginTop: 3, color: C.ink3 }]}>Registered on the government e-invoice portal. The QR code is the signed code from the portal.</Text>
            </View>
          </View>
        ) : null}

        {data.upiPay ? (
          <View style={s.upiBox} wrap={false}>
            {/* react-pdf's Image: a PDF drawing has no alt text */}
            {/* eslint-disable-next-line jsx-a11y/alt-text */}
            <Image src={{ data: data.upiPay.png, format: "png" }} style={s.upiQr} />
            <View style={{ flex: 1 }}>
              <Text style={s.small}>Pay by UPI</Text>
              <Text style={s.notes}>Scan with any UPI app. UPI ID: {data.upiPay.upiId}</Text>
              <Text style={[s.notes, { marginTop: 3 }]}>
                Amount in the code: <Money value={data.upiPay.amountMinor} currency="INR" bold /> (balance on {data.upiPay.asOf}). If you have paid part of it since, change the amount in your app.
              </Text>
              <Text style={[s.notes, { marginTop: 3, color: C.ink3 }]}>Check the name and amount in your UPI app before you pay.</Text>
            </View>
          </View>
        ) : null}

        {data.seller.terms ? (
          <View style={s.notesBox} wrap={false}>
            <Text style={s.small}>Terms and conditions</Text>
            <Text style={s.notes}>{data.seller.terms}</Text>
          </View>
        ) : null}

        {isInvoice && data.seller.signature ? (
          <View style={{ marginTop: 18, alignSelf: "flex-end", width: 190 }} wrap={false}>
            <Text style={[s.small, { textAlign: "right" }]}>For {data.seller.name}</Text>
            {/* eslint-disable-next-line jsx-a11y/alt-text */}
            <Image src={{ data: data.seller.signature.data, format: data.seller.signature.format }} style={{ height: 52, width: 190, objectFit: "contain", objectPosition: "100% 50%", marginTop: 4 }} />
            <Text style={[s.small, { textAlign: "right", borderTopWidth: 0.75, borderTopColor: C.ink3, paddingTop: 3 }]}>Authorised signatory</Text>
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
