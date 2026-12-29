import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { SellerBlock, pdfAccent, type SellerInfo } from "./seller";
import { parseBody, type ProposalSection } from "@/lib/proposal/sections";

export interface ProposalPdfData {
  seller: SellerInfo;
  clientName: string;
  /** Address, GSTIN and contact lines of a saved client (empty when the client is not saved). */
  clientDetails?: string[];
  title: string;
  issueDate: string;
  sections: ProposalSection[]; // already filtered to printable sections
}

const C = { ink: "#17140F", ink2: "#4F4A42", ink3: "#6F695F", indigo: "#1D2124", border: "#DDD6C8" };

const s = StyleSheet.create({
  page: { fontFamily: "Inter", fontSize: 10, color: C.ink, paddingTop: 48, paddingBottom: 64, paddingHorizontal: 48 },
  head: { flexDirection: "row", justifyContent: "space-between", borderBottomWidth: 2, borderBottomColor: C.ink, paddingBottom: 18 },
  docLabel: { fontSize: 22, fontWeight: 700, color: C.indigo, textAlign: "right" },
  meta: { fontSize: 9, color: C.ink2, textAlign: "right", marginTop: 4 },
  small: { fontSize: 8, color: C.ink3, textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 4, fontWeight: 600 },
  clientName: { fontSize: 12, fontWeight: 600 },
  clientDetail: { fontSize: 9, color: C.ink2, lineHeight: 1.5, marginTop: 1 },
  title: { fontSize: 20, fontWeight: 700, marginTop: 20 },
  section: { marginTop: 20 },
  heading: { fontSize: 13, fontWeight: 700, marginBottom: 6 },
  p: { fontSize: 10, color: C.ink2, lineHeight: 1.55, marginBottom: 6 },
  li: { flexDirection: "row", marginBottom: 3 },
  bullet: { width: 12, color: C.ink2 },
  liText: { flex: 1, fontSize: 10, color: C.ink2, lineHeight: 1.55 },
  footer: { position: "absolute", bottom: 28, left: 48, right: 48, flexDirection: "row", justifyContent: "space-between", fontSize: 8, color: C.ink3, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 8 },
});

export function ProposalPdf({ data }: { data: ProposalPdfData }) {
  return (
    <Document title={data.title || "Proposal"} author={data.seller.name} creator="QuoteCraft AI">
      <Page size="A4" style={s.page}>
        <View style={[s.head, { borderBottomColor: pdfAccent(data.seller) }]}>
          <SellerBlock seller={data.seller} />
          <View>
            <Text style={[s.docLabel, { color: pdfAccent(data.seller) }]}>Proposal</Text>
            <Text style={s.meta}>{data.issueDate}</Text>
          </View>
        </View>

        <View style={{ marginTop: 22 }}>
          <Text style={s.small}>Prepared for</Text>
          <Text style={s.clientName}>{data.clientName}</Text>
          {(data.clientDetails ?? []).map((line, i) => (
            <Text key={i} style={s.clientDetail}>{line}</Text>
          ))}
        </View>
        {data.title ? <Text style={s.title}>{data.title}</Text> : null}

        {data.sections.map((sec) => (
          <View key={sec.id} style={s.section}>
            {/* minPresenceAhead keeps a heading from being stranded at the bottom of a page */}
            <Text style={s.heading} minPresenceAhead={60}>{sec.heading}</Text>
            {parseBody(sec.body).map((b, i) =>
              b.type === "p" ? (
                <Text key={i} style={s.p}>{b.text}</Text>
              ) : (
                <View key={i} style={{ marginBottom: 6 }}>
                  {b.items.map((item, j) => (
                    <View key={j} style={s.li} wrap={false}>
                      <Text style={s.bullet}>•</Text>
                      <Text style={s.liText}>{item}</Text>
                    </View>
                  ))}
                </View>
              ),
            )}
          </View>
        ))}

        <View style={s.footer} fixed>
          <Text>{data.seller.name}</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}
