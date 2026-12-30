import { accentProblem } from "@/lib/brand/accent";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { getBusinessProfile } from "@/lib/business/profile";
import { getClient } from "@/lib/clients/repo";
import { addMonths, formatIsoDate, todayIst } from "@/lib/dates";
import { summaryStatus, type DisplayStatus } from "@/lib/documents/status";
import { formatMoney } from "@/lib/money";
import type { SharedPortal } from "./repo";

const { documents: d, shareLinks: sl } = schema;

/** Most rows the page lists. Open items come first, so the cap can only ever cut old history. */
export const PORTAL_MAX_ROWS = 50;
/** History kept on the page: documents issued in the last 12 months. Open items are always shown. */
export const PORTAL_HISTORY_MONTHS = 12;

export type PortalTone = "danger" | "warning" | "success" | "neutral" | "info";

export interface PortalRow {
  id: string;
  kind: "quotation" | "invoice" | "credit_note";
  number: string;
  title: string;
  statusLabel: string;
  tone: PortalTone;
  /** Already formatted. Open invoices show what is still owed; everything else the document total. */
  amount: string;
  amountNote: string;
  dateLabel: string;
}

export interface PortalTotal {
  currency: string;
  outstanding: string;
  invoiceCount: number;
  overdueCount: number;
  overdue: string;
}

export interface PublicPortal {
  business: string;
  /** Whether the business has a logo (fetched from the portal's own logo route). */
  hasLogo: boolean;
  /** The business's own accent colour ("#RRGGBB") for the page, or null for the default. */
  accent: string | null;
  clientName: string;
  todayLabel: string;
  totals: PortalTotal[];
  open: PortalRow[];
  recent: PortalRow[];
  /** Rows left out only because of the row cap (old history). */
  hidden: number;
}

const LABEL: Record<DisplayStatus, [string, PortalTone]> = {
  draft: ["Draft", "neutral"],
  sent: ["Sent", "info"],
  accepted: ["Accepted", "success"],
  rejected: ["Declined", "neutral"],
  paid: ["Paid", "success"],
  void: ["Cancelled", "neutral"],
  expired: ["Expired", "neutral"],
  overdue: ["Overdue", "danger"],
  partial: ["Part paid", "warning"],
};
const isIso = (v: string | null): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);

/**
 * Builds a client's portal from what is SAVED: only this client's issued documents in this workspace (never drafts or
 * cancelled ones, never proposals, never a document whose own link the owner turned off), with amounts from the same
 * saved totals, payments and credit notes as everywhere else. Nothing comes from the browser. Null when the client is gone.
 */
export async function loadPublicPortal(shared: SharedPortal, today: string = todayIst()): Promise<PublicPortal | null> {
  const db = getDb();
  const client = await getClient(db, shared.workspaceId, shared.clientId);
  if (!client) return null;
  const profile = await getBusinessProfile(db, shared.workspaceId);

  const rows = await db
    .select({
      id: d.id,
      type: d.type,
      number: d.number,
      title: d.title,
      status: d.status,
      currency: d.currency,
      totalMinor: d.totalMinor,
      createdAt: d.createdAt,
      issueDate: sql<string | null>`${d.content}->>'issueDate'`,
      dueDate: sql<string | null>`${d.content}->>'dueDate'`,
      validUntil: sql<string | null>`${d.content}->>'validUntil'`,
      paidMinor: sql<string>`(select coalesce(sum(payments.amount_minor), 0) from payments where payments.document_id = documents.id)`,
      creditedMinor: sql<string>`(select coalesce(sum(cn.total_minor), 0) from documents cn where cn.type = 'credit_note' and cn.status = 'sent' and cn.workspace_id = documents.workspace_id and cn.content->>'invoiceId' = documents.id::text)`,
      linkActive: sl.active,
    })
    .from(d)
    .leftJoin(sl, and(eq(sl.documentId, d.id), eq(sl.workspaceId, d.workspaceId)))
    .where(
      and(
        eq(d.workspaceId, shared.workspaceId),
        eq(d.clientId, shared.clientId),
        inArray(d.type, ["quotation", "invoice", "credit_note"]),
        inArray(d.status, ["sent", "accepted", "rejected", "paid"]),
      ),
    );

  const since = addMonths(today, -PORTAL_HISTORY_MONTHS);
  const open: (PortalRow & { sort: [number, string] })[] = [];
  const recent: (PortalRow & { issued: string })[] = [];
  const totals = new Map<string, { outstanding: bigint; invoiceCount: number; overdueCount: number; overdue: bigint }>();

  for (const r of rows) {
    if (r.linkActive === false) continue; // the owner turned this document's link off on purpose
    if (r.totalMinor === null || !r.currency || (r.type !== "quotation" && r.type !== "invoice" && r.type !== "credit_note")) continue;
    const issued = isIso(r.issueDate) ? r.issueDate : r.createdAt.toISOString().slice(0, 10);
    const due = isIso(r.dueDate) ? r.dueDate : null;
    const valid = isIso(r.validUntil) ? r.validUntil : null;
    const paid = BigInt(r.paidMinor);
    const credited = BigInt(r.creditedMinor);
    const money = (v: bigint) => formatMoney(v, r.currency!);
    const status = summaryStatus({ type: r.type, status: r.status, validUntil: valid, dueDate: due, paidMinor: paid, creditedMinor: credited, totalMinor: r.totalMinor }, today);
    const [statusLabel, tone] = r.type === "quotation" && status === "sent" ? (["Awaiting your answer", "info"] as const) : r.type === "invoice" && status === "sent" ? (["Awaiting payment", "info"] as const) : r.type === "credit_note" ? (["Issued", "neutral"] as const) : LABEL[status];
    const base = { id: r.id, kind: r.type, number: r.number ?? "", title: r.title, statusLabel, tone };

    const balance = r.totalMinor - paid - credited;
    if (r.type === "invoice" && r.status === "sent" && balance > 0n) {
      const late = due !== null && due < today;
      const t = totals.get(r.currency) ?? { outstanding: 0n, invoiceCount: 0, overdueCount: 0, overdue: 0n };
      t.outstanding += balance;
      t.invoiceCount++;
      if (late) { t.overdueCount++; t.overdue += balance; }
      totals.set(r.currency, t);
      open.push({ ...base, amount: money(balance), amountNote: "still to pay", dateLabel: due ? `${late ? "Was due" : "Due"} ${formatIsoDate(due)}` : "No due date", sort: [late ? 0 : 1, late ? String(100000 - daysBetween(today, due!)).padStart(6, "0") : (due ?? "9999-12-31")] });
    } else if (r.type === "quotation" && r.status === "sent" && !(valid && valid < today)) {
      open.push({ ...base, amount: money(r.totalMinor), amountNote: "total", dateLabel: valid ? `Valid until ${formatIsoDate(valid)}` : "No expiry date", sort: [2, valid ?? "9999-12-31"] });
    } else if (issued >= since) {
      recent.push({ ...base, amount: money(r.totalMinor), amountNote: "total", dateLabel: `Issued ${formatIsoDate(issued)}`, issued });
    }
  }

  open.sort((a, b) => a.sort[0] - b.sort[0] || a.sort[1].localeCompare(b.sort[1]));
  recent.sort((a, b) => b.issued.localeCompare(a.issued));
  const shownOpen = open.slice(0, PORTAL_MAX_ROWS);
  const shownRecent = recent.slice(0, Math.max(0, PORTAL_MAX_ROWS - shownOpen.length));
  const strip = ({ id, kind, number, title, statusLabel, tone, amount, amountNote, dateLabel }: PortalRow): PortalRow => ({ id, kind, number, title, statusLabel, tone, amount, amountNote, dateLabel });

  return {
    business: profile.businessName || "Your supplier",
    hasLogo: profile.hasLogo,
    accent: profile.accentColor && accentProblem(profile.accentColor) === null ? profile.accentColor.toUpperCase() : null,
    clientName: client.name,
    todayLabel: formatIsoDate(today),
    totals: [...totals.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([currency, t]) => ({ currency, outstanding: formatMoney(t.outstanding, currency), invoiceCount: t.invoiceCount, overdueCount: t.overdueCount, overdue: formatMoney(t.overdue, currency) })),
    open: shownOpen.map(strip),
    recent: shownRecent.map(strip),
    hidden: open.length - shownOpen.length + (recent.length - shownRecent.length),
  };
}
