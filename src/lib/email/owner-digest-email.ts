import { oneLine } from "./document-email";
import { escapeHtml } from "./templates";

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
  /** Quotations a client answered. */
  answers: { number: string; client: string; action: "accepted" | "declined"; amount: string }[];
  url: string;
}

const C = { ink: "#0B1020", ink2: "#475069", ink3: "#7A8299", indigo: "#4F46E5", lavender: "#EEF1FF", canvas: "#F7F8FC", border: "#E3E6F0", danger: "#B42318" };
const FONT = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/** True when there is nothing at all to tell the owner: then no email is sent. */
export function digestIsEmpty(d: DigestData): boolean {
  return d.currencies.length === 0 && d.emailsSent === 0 && d.emailsFailed === 0 && d.scheduledProblems.length === 0 && d.answers.length === 0;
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
  if (d.scheduledProblems.length) {
    section("Needs your attention", d.scheduledProblems.map((p) => `- ${p.number}: scheduled send did not go out. ${p.note}`), d.scheduledProblems.map((p) => row(`${p.number}: scheduled send did not go out. ${oneLine(p.note, 160)}`, "", C.danger)).join(""));
  }
  t.push(`Open QuoteCraft: ${d.url}`, "", "You get this because you switched on the daily summary in Settings. You can switch it off there any time.");

  const safeUrl = escapeHtml(d.url);
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:${C.canvas};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.canvas}" style="background:${C.canvas};">
<tr><td align="center" style="padding:32px 16px;">
  <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;">
    <tr><td bgcolor="#FFFFFF" style="background:#FFFFFF;border:1px solid ${C.border};border-top:4px solid ${C.indigo};border-radius:14px;padding:28px 28px 24px;">
      <p style="margin:0 0 4px;font:800 18px/1.3 ${FONT};color:${C.ink};">Your daily summary</p>
      <p style="margin:0 0 4px;font:400 14px/1.5 ${FONT};color:${C.ink3};">${escapeHtml(d.dayLabel)}</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${h.join("")}</table>
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 18px;"><tr>
        <td bgcolor="${C.indigo}" style="border-radius:10px;background:${C.indigo};"><a href="${safeUrl}" target="_blank" style="display:inline-block;padding:13px 24px;font:600 15px/1 ${FONT};color:#FFFFFF;text-decoration:none;border-radius:10px;">Open QuoteCraft</a></td>
      </tr></table>
      <p style="margin:0;padding-top:14px;border-top:1px solid ${C.border};font:400 12px/1.6 ${FONT};color:${C.ink3};">You get this because you switched on the daily summary in Settings. You can switch it off there any time.</p>
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;

  return { subject, text: t.join("\n"), html };
}
