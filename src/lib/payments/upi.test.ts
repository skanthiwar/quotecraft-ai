import { describe, expect, it } from "vitest";
import { profileSchema } from "@/lib/business/validation";
import { isValidUpiId, upiAmount, upiPayLink, upiQrDataUri } from "./upi";

describe("UPI amount", () => {
  it("is exact, with two decimals, using integers only", () => {
    expect(upiAmount(6372000n)).toBe("63720.00");
    expect(upiAmount(5n)).toBe("0.05");
    expect(upiAmount(1234567890123n)).toBe("12345678901.23");
    expect(upiAmount(80519_66n)).toBe("80519.66");
  });
  it("refuses zero and negative amounts", () => {
    expect(() => upiAmount(0n)).toThrow();
    expect(() => upiAmount(-100n)).toThrow();
  });
});

describe("UPI ID", () => {
  it("accepts normal addresses and rejects anything that could change the link", () => {
    for (const ok of ["name@okhdfcbank", "laksh.works-1@ybl", "9876543210@paytm", "a_b@upi"]) expect(isValidUpiId(ok)).toBe(true);
    for (const bad of ["", "name", "@bank", "name@", "a@b", "na me@bank", "name@bank&am=1", "name@bank?x=1", "name@@bank", "name@bank/evil", "x".repeat(70) + "@bank"]) expect(isValidUpiId(bad)).toBe(false);
  });
  it("the business profile accepts it, stores blank as null, and explains a bad one", () => {
    const base = { businessName: "Sample Studio", gstin: "", address: "", city: "", state: "", pincode: "", email: "", phone: "", website: "", paymentDetails: "", defaultTerms: "" };
    expect(profileSchema.parse({ ...base }).upiId).toBeNull(); // older callers without the field still work
    expect(profileSchema.parse({ ...base, upiId: "  " }).upiId).toBeNull();
    expect(profileSchema.parse({ ...base, upiId: " shop@ybl " }).upiId).toBe("shop@ybl");
    const bad = profileSchema.safeParse({ ...base, upiId: "not a upi" });
    expect(bad.success ? "" : bad.error.issues[0].message).toContain("UPI ID");
  });
});

describe("UPI link and QR", () => {
  it("builds the standard link with the exact amount, INR and an escaped name", () => {
    const link = upiPayLink({ upiId: "shop@ybl", payeeName: "Laksh & Sons\nLtd", amountMinor: 6210000n, note: "Invoice INV-2026-0002" });
    const u = new URL(link.replace("upi://", "https://x/"));
    expect(link.startsWith("upi://pay?")).toBe(true);
    expect(u.searchParams.get("pa")).toBe("shop@ybl");
    expect(u.searchParams.get("pn")).toBe("Laksh & Sons Ltd");
    expect(u.searchParams.get("am")).toBe("62100.00");
    expect(u.searchParams.get("cu")).toBe("INR");
    expect(u.searchParams.get("tn")).toBe("Invoice INV-2026-0002");
    expect(link).not.toContain("+");
    expect(link).not.toMatch(/[\r\n]/);
  });
  it("refuses an invalid UPI ID instead of building a link", () => {
    expect(() => upiPayLink({ upiId: "bad", payeeName: "X", amountMinor: 100n, note: "n" })).toThrow();
  });
  it("makes a QR as an SVG image", async () => {
    const uri = await upiQrDataUri("upi://pay?pa=shop@ybl&am=1.00&cu=INR");
    expect(uri.startsWith("data:image/svg+xml;utf8,")).toBe(true);
    expect(decodeURIComponent(uri.split(",")[1])).toContain("<svg");
  });
});
