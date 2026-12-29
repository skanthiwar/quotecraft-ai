import { describe, expect, it } from "vitest";
import { combinedReminderMessage } from "./combined-reminder-email";
import { documentEmailMessage } from "./document-email";
import { digestMessage } from "./owner-digest-email";
import { paidNoticeEmailMessage } from "./paid-notice-email";
import { receiptEmailMessage } from "./receipt-email";
import { reminderEmailMessage } from "./reminder-email";
import { responseEmailMessage } from "./response-email";
import { amountCard, C, emailFrame, resetPasswordEmail, verificationEmail } from "./templates";
import { trialEndingMessage } from "./trial-ending-email";

const url = "https://app.example.com/share/abc?x=1&y=2";
const doc = { businessName: "Sample Studio", docLabel: "Tax invoice", number: "INV-1", clientName: "Sample Retail", facts: [{ label: "Invoice total", value: "₹23,600.00" }, { label: "Balance due", value: "₹13,600.00" }, { label: "Due date", value: "15 Jan 2027" }], message: "", url, replyTo: "billing@samplestudio.example", hasPdf: true };
const rem = { businessName: "Sample Studio", docLabel: "Tax invoice", number: "INV-1", clientName: "Sample Retail", balance: "₹62,100.00", dueLabel: "10 Dec 2026", daysOverdue: 18, message: "", url, replyTo: "billing@samplestudio.example" };

const everyEmail = () => ({
  verify: verificationEmail({ to: "a@x.com", name: "Asha", url }),
  reset: resetPasswordEmail({ to: "a@x.com", name: "Asha", url }),
  document: documentEmailMessage(doc),
  reminder: reminderEmailMessage(rem),
  receipt: receiptEmailMessage({ businessName: "Sample Studio", clientName: "Sample Retail", receiptNumber: "RC-1", invoiceLabel: "Invoice INV-1", amount: "₹50,000.00", paidOn: "28 Dec 2026", methodLabel: "UPI", balanceAfter: null, message: "", replyTo: "billing@samplestudio.example" }),
  combined: combinedReminderMessage({ businessName: "Sample Studio", clientName: "Sample Retail", total: "₹1,00.00", replyTo: "billing@samplestudio.example", items: [{ label: "INV-1", balance: "₹1.00", dueLabel: "1 Dec 2026", daysOverdue: 5, url }, { label: "INV-2", balance: "₹2.00", dueLabel: null, daysOverdue: 0, url }] }),
  response: responseEmailMessage({ action: "accepted", responderName: "Ravi", note: "ok", clientName: "Sample Retail", number: "QT-1", title: "Site", total: "₹1.00", url }),
  paid: paidNoticeEmailMessage({ payerName: "Ravi", clientName: "Sample Retail", number: "INV-1", amount: "₹1.00", paidOn: "28 Dec 2026", reference: "ref", url }),
  trial: trialEndingMessage({ daysLeft: 2, endsOnLabel: "30 Dec 2026", priceInr: 499, url }),
  digest: digestMessage({ dayLabel: "29 Dec 2026", currencies: [], emailsSent: 1, emailsFailed: 0, scheduledProblems: [], waiting: { paidNotices: 0, onlineReview: 0 }, answers: [], url }),
});

describe("every email shares one premium brand frame", () => {
  it.each(Object.entries(everyEmail()))("%s: centred 600px card, brand gradient header, preheader, light-only, no scripts or images", (_n, m) => {
    expect(m.html).toContain('max-width:600px');
    expect(m.html).toContain(C.indigo);
    expect(m.html).toContain("linear-gradient");
    expect(m.html).toContain('<meta name="viewport"');
    expect(m.html).toContain('<meta name="color-scheme" content="light">');
    expect(m.html).toContain("display:none;max-height:0"); // inbox preview text
    expect(m.html).not.toMatch(/<script|<img|<link|javascript:/i);
    expect(m.html).toContain("@media only screen and (max-width:480px)");
    expect(m.subject).not.toMatch(/[\r\n]/);
  });
  it("every gradient sits on a solid brand colour, so apps that ignore gradients still show the brand", () => {
    const html = emailFrame({ title: "t", preheader: "p", brand: "Biz", body: "", footer: "f" });
    expect(html).toMatch(/bgcolor="#17140F"/);
    expect(html).toMatch(/bgcolor="#1D2124"/);
  });
  it("the header shows the business initial and name for client emails", () => {
    const { html } = documentEmailMessage({ ...doc, businessName: "sample studio" });
    expect(html).toMatch(/>S<\/td>/);
    expect(html).toContain(">sample studio</td>");
  });
});

describe("the bill block", () => {
  it("leads with what is still owed in large type, then the other figures", () => {
    const { html } = documentEmailMessage(doc);
    expect(html.indexOf("₹13,600.00")).toBeLessThan(html.indexOf("₹23,600.00"));
    expect(html).toContain("Balance due");
    expect(html).toContain("Invoice total");
    expect(html).toContain("15 Jan 2027");
    expect(html).toContain("font:800 34px");
  });
  it("with no balance line it leads with the total", () => {
    const { html } = documentEmailMessage({ ...doc, docLabel: "Quotation", facts: [{ label: "Total", value: "₹1,18,000.00" }, { label: "Valid until", value: "10 Jan 2027" }] });
    expect(html).toContain("₹1,18,000.00");
    expect(html).toContain("Valid until");
  });
  it("a document with no figures still renders without a bill block", () => {
    expect(documentEmailMessage({ ...doc, facts: [] }).html).not.toContain("font:800 34px");
  });
  it("a late reminder shows days overdue; a not-yet-due one shows the due date; a receipt shows paid in full", () => {
    expect(reminderEmailMessage(rem).html).toContain("18 days overdue");
    expect(reminderEmailMessage({ ...rem, daysOverdue: 0, dueLabel: "10 Jan 2027" }).html).toContain("Due 10 Jan 2027");
    expect(everyEmail().receipt.html).toContain("Paid in full");
  });
  it("escapes everything inside the card", () => {
    const html = amountCard({ eyebrow: "<b>x</b>", amount: "<i>1</i>", amountLabel: "<u>l</u>", pill: { text: "<s>p</s>", tone: "good" }, rows: [["<a>", "<em>"]] });
    expect(html).not.toMatch(/<(b|i|u|s|a|em)>/);
  });
});

describe("trust", () => {
  it("client emails tell the reader to check with the business directly before paying", () => {
    for (const m of [documentEmailMessage(doc), reminderEmailMessage(rem), everyEmail().combined]) {
      expect(m.text).toContain("Contact Sample Studio directly at billing@samplestudio.example before you pay anything");
      expect(m.html).toContain("before you pay anything");
    }
  });
  it("our own notifications say who they are for", () => {
    for (const k of ["response", "paid", "trial", "digest"] as const) expect(everyEmail()[k].html).toContain("A notification from QuoteCraft AI to the owner of this account");
  });
  it("the paid notice is clearly only a claim", () => {
    const m = everyEmail().paid;
    expect(m.html).toContain("Not yet confirmed by you");
    expect(m.html).toContain("Amount they say they paid");
  });
  it("the link is always shown in full so a reader can see where it goes", () => {
    const enc = url.replace(/&/g, "&amp;");
    expect(documentEmailMessage(doc).html.split(enc).length - 1).toBe(3);
  });
});
