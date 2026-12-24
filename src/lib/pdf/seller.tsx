import { Image, StyleSheet, Text, View } from "@react-pdf/renderer";

export interface SellerInfo {
  name: string;
  /** The seller's GSTIN, when set. Decides between "Tax invoice" and plain "Invoice". */
  gstin?: string;
  logo?: { data: Buffer; format: "png" | "jpg" };
  /** Already-formatted lines under the name (address, GSTIN, contact). */
  details: string[];
  /** Printed on quotations: bank/UPI details and standard terms from the business profile. */
  paymentDetails?: string;
  terms?: string;
}

const s = StyleSheet.create({
  logo: { height: 42, width: 150, objectFit: "contain", objectPosition: "0% 50%", marginBottom: 8 },
  name: { fontSize: 18, fontWeight: 700 },
  detail: { fontSize: 8.5, color: "#475069", lineHeight: 1.5, marginTop: 1 },
});

/** The left side of the document header: logo, business name and details. */
export function SellerBlock({ seller }: { seller: SellerInfo }) {
  return (
    <View style={{ maxWidth: 300 }}>
      {/* react-pdf's Image, not an HTML <img>: there is no alt text in a PDF drawing */}
      {/* eslint-disable-next-line jsx-a11y/alt-text */}
      {seller.logo ? <Image src={{ data: seller.logo.data, format: seller.logo.format }} style={s.logo} /> : null}
      <Text style={s.name}>{seller.name}</Text>
      <View style={{ marginTop: 4 }}>
        {seller.details.map((line, i) => (
          <Text key={i} style={s.detail}>
            {line}
          </Text>
        ))}
      </View>
    </View>
  );
}
