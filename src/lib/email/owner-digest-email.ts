import { oneLine } from "./document-email";
import { C as BRAND, ctaButton, emailFrame, escapeHtml, fineLines } from "./templates";

/**
 * The owner's morning summary, written for the owner, not a client. Every figure comes from saved records and is added up
 * by the server; amounts in different currencies are never added together. Same email rules as the others: inline styles
 * only, everything typed by a person is escaped, one-line subject.
 */

export interface DigestLine {
  number: string;
  client: string;
  /** Already formatted, e.g. "₹23,600.00". */
  amount: string;
  /** Plain-words detail, e.g. "12 days overdue". */
  detail: string;
}

export interface DigestCurrency {
  currency: string;
  overdueCount: number;
  overdueTotal: string;
  outstandingTotal: string;
  /** The most overdue first, capped. */
  topOverdue: DigestLine[];
  newlyOverdue: DigestLine[];
  dueSoon: DigestLine[];
  dueSoonTotal: string;
  paymentsCount: number;
  paymentsTotal: string;
}

export interface DigestData {
  /** The day the summary was made, formatted, e.g. "29 Dec 2026". */
  dayLabel: string;
  currencies: DigestCurrency[];
  emailsSent: number;
  emailsFailed: number;
  /** Scheduled invoice sends that did not go out, with the reason in plain words. */
  scheduledProblems: { number: string; note: string }[];
  /** Things waiting for the owner right now (not just yesterday), until they deal with them. */
  waiting: { paidNotices: number; onlineReview: number };
  /** Quotations a client answered. */
  answers: { number: string; client: string; action: "accepted" | "declined"; amount: string }[];
  url: string;
}

const C = { ...BRAND, danger: BRAND.dangerInk };
const FONT = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/** True when there is nothing at all to tell the owner: then no email is sent. */
export function digestIsEmpty(d: DigestData): boolean {
  return d.currencies.length === 0 && d.emailsSent === 0 && d.emailsFailed === 0 && d.scheduledProblems.length === 0 && d.answers.length === 0 && d.waiting.paidNotices === 0 && d.waiting.onlineReview === 0;
}

export function digestMessage(d: DigestData): { subject: string; text: string; html: string } {
  const overdue = d.currencies.filter((c) => c.overdueCount > 0);
  const lead = overdue.length ? `${overdue.map((c) => `${c.overdueTotal} overdue`).join(", ")}` : "nothing overdue";
  const subject = oneLine(`Your daily summary, ${d.dayLabel}: ${lead}`, 150);

  const t: string[] = [`Good morning. Here is your QuoteCraft summary for ${d.dayLabel}.`, ""];
  const h: string[] = [];
  const section = (title: string, lines: string[], htmlRows: string) => {
    t.push(title.toUpperCase(), ...lines, "");
    h.push(`<tr><td style="padding:18px 0 6px;font:700 12px/1.3 ${FONT};letter-spacing:0.06em;color:${C.ink3};">${escapeHtml(title.toUpperCase())}</td></tr>${htmlRows}`);
  };
  const row = (left: string, right: string, color = C.ink) =>
    `<tr><td style="padding:5px 0;font:400 14px/1.45 ${FONT};color:${C.ink2};">${escapeHtml(left)}</td><td align="right" style="padding:5px 0 5px 12px;font:700 14px/1.45 ${FONT};color:${color};">${escapeHtml(right)}</td></tr>`;
  const lineRows = (xs: DigestLine[]) => xs.map((x) => row(`${x.number} · ${oneLine(x.client, 40)} (${x.detail})`, x.amount)).join("");
  const lineText = (xs: DigestLine[]) => xs.map((x) => `- ${x.number} · ${oneLine(x.client, 40)} (${x.detail}): ${x.amount}`);

  for (const c of d.currencies) {
    const tag = d.currencies.length > 1 ? ` (${c.currency})` : "";
    if (c.overdueCount > 0) {
      section(`Overdue${tag}`, [`${c.overdueCount} invoice${c.overdueCount === 1 ? "" : "s"}, ${c.overdueTotal} in all`, ...lineText(c.topOverdue)], row(`${c.overdueCount} invoice${c.overdueCount === 1 ? "" : "s"}, ${c.overdueTotal} in all`, "", C.danger) + lineRows(c.topOverdue));
    }
    if (c.newlyOverdue.length) section(`Became overdue yesterday${tag}`, lineText(c.newlyOverdue), lineRows(c.newlyOverdue));
    if (c.dueSoon.length) section(`Due in the next 3 days${tag}`, [`${c.dueSoon.length} invoice${c.dueSoon.length === 1 ? "" : "s"}, ${c.dueSoonTotal}`, ...lineText(c.dueSoon)], row(`${c.dueSoon.length} invoice${c.dueSoon.length === 1 ? "" : "s"}, ${c.dueSoonTotal}`, "") + lineRows(c.dueSoon));
    if (c.paymentsCount > 0) section(`Payments recorded for yesterday${tag}`, [`${c.paymentsCount} payment${c.paymentsCount === 1 ? "" : "s"}: ${c.paymentsTotal}`], row(`${c.paymentsCount} payment${c.paymentsCount === 1 ? "" : "s"}`, c.paymentsTotal));
  }
  if (d.answers.length) {
    const ls = d.answers.map((a) => `${a.number} · ${oneLine(a.client, 40)}: ${a.action === "accepted" ? "accepted" : "declined"} (${a.amount})`);
    section("Quotations answered yesterday", ls.map((l) => `- ${l}`), d.answers.map((a) => row(`${a.number} · ${oneLine(a.client, 40)}`, `${a.action === "accepted" ? "Accepted" : "Declined"} · ${a.amount}`)).join(""));
  }
  if (d.emailsSent || d.emailsFailed) {
    const line = `${d.emailsSent} email${d.emailsSent === 1 ? "" : "s"} went to clients${d.emailsFailed ? `, ${d.emailsFailed} did not go out` : ""}`;
    section("Emails yesterday", [line + ". Sent means the email service accepted it, not that it was delivered or read."], row(line, ""));
  }
  const waits: string[] = [];
  if (d.waiting.paidNotices) waits.push(`${d.waiting.paidNotices} client payment notice${d.waiting.paidNotices === 1 ? " is" : "s are"} waiting for you to confirm or dismiss. It is only the client's word until you check your account.`);
  if (d.waiting.onlineReview) waits.push(`${d.waiting.onlineReview} online payment${d.waiting.onlineReview === 1 ? " needs" : "s need"} your review (see the invoice). Check your Razorpay dashboard.`);
  if (waits.length) section("Waiting for you", waits.map((w) => `- ${w}`), waits.map((w) => row(w, "", C.danger)).join(""));
  if (d.scheduledProblems.length) {
    section("Needs your attention", d.scheduledProblems.map((p) => `- ${p.number}: scheduled send did not go out. ${p.note}`), d.scheduledProblems.map((p) => row(`${p.number}: scheduled send did not go out. ${oneLine(p.note, 160)}`, "", C.danger)).join(""));
  }
  t.push(`Open QuoteCraft: ${d.url}`, "", "You get this because you switched on the daily summary in Settings. You can switch it off there any time.");

  const html = emailFrame({
    title: subject,
    preheader: lead.charAt(0).toUpperCase() + lead.slice(1),
    brand: "QuoteCraft",
    eyebrow: "DAILY SUMMARY",
    body: [
      `<p style="margin:0 0 2px;font:800 22px/1.3 ${FONT};letter-spacing:-0.02em;color:${C.ink};">Your daily summary</p>`,
      `<p style="margin:0 0 6px;font:400 14px/1.5 ${FONT};color:${C.ink3};">${escapeHtml(d.dayLabel)}</p>`,
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px;">${h.join("")}</table>`,
      ctaButton("Open QuoteCraft", d.url),
      fineLines(["You get this because you switched on the daily summary in Settings. You can switch it off there any time."]),
    ].join("\n      "),
    footer: "A notification from QuoteCraft AI to the owner of this account. Only you receive it.",
  });

  return { subject, text: t.join("\n"), html };
}
