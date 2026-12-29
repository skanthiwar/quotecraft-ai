import { AlertTriangle, ArrowRight, CheckCircle2, FileCheck2, FileText, Percent, ReceiptIndianRupee, Send, Users, Wallet } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { DocumentList } from "@/components/documents/document-list";
import { SpentCard } from "@/components/expenses/spent-card";
import { ReceivedCard } from "@/components/documents/received-card";
import { ButtonLink } from "@/components/ui/button";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/session";
import { todayIst } from "@/lib/dates";
import { getDashboardStats, listDocuments } from "@/lib/documents/repo";
import { expenseTotals } from "@/lib/expenses/repo";
import { monthRange } from "@/lib/reports/gst-register";
import { winRatePercent } from "@/lib/documents/status";
import { formatMoney } from "@/lib/money";
import { receivedThisMonth } from "@/lib/payments/received";

export const metadata = { title: "Overview · QuoteCraft AI" };

const actions = [
  {
    href: "/quotations/new",
    icon: ReceiptIndianRupee,
    title: "Create a quotation",
    body: "Add line items and get exact GST totals, then download a polished PDF.",
  },
  {
    href: "/proposals/new",
    icon: FileText,
    title: "Write a proposal",
    body: "Build a structured proposal from proven sections and export it as a PDF.",
  },
];

export default async function DashboardPage() {
  const session = await requireSession();
  const db = getDb();
  const month = monthRange(todayIst());
  const [stats, recent, received, spentMonth, spentEver] = await Promise.all([
    getDashboardStats(db, session.workspaceId, { today: todayIst() }),
    listDocuments(db, session.workspaceId, null, 5),
    receivedThisMonth(db, session.workspaceId, todayIst()),
    expenseTotals(db, session.workspaceId, { from: month.from, to: month.to }),
    expenseTotals(db, session.workspaceId, { from: "2000-01-01", to: "9999-12-31" }),
  ]);

  // Every figure below is a real count or sum of what is saved. Sent/Accepted/Declined are
  // statuses the user sets by hand, so the pipeline row says "marked", not "tracked".
  const winRate = winRatePercent(stats.accepted, stats.rejected);
  const inrNote = stats.hasNonInr ? "Rupee quotations only" : "Quotation value";
  const pipeline = [
    { label: "Awaiting reply", value: String(stats.sent), note: stats.sent ? `${formatMoney(stats.sentInrMinor, "INR")} · ${inrNote.toLowerCase()}` : "Marked as sent", icon: Send },
    { label: "Accepted", value: String(stats.accepted), note: stats.accepted ? `${formatMoney(stats.acceptedInrMinor, "INR")} · ${inrNote.toLowerCase()}` : "Nothing accepted yet", icon: CheckCircle2 },
    { label: "Win rate", value: winRate === null ? "–" : `${winRate}%`, note: winRate === null ? "Needs an accepted or declined quote" : `${stats.accepted} accepted, ${stats.rejected} declined`, icon: Percent },
  ];
  // Invoices: unpaid = marked Sent and not yet Paid. Overdue ones are the unpaid ones past their due date.
  const billing = [
    { label: "Unpaid invoices", value: String(stats.unpaid), note: stats.unpaid ? `${formatMoney(stats.unpaidInrMinor, "INR")} · rupee invoices` : "Nothing waiting for payment", icon: FileCheck2 },
    { label: "Overdue", value: String(stats.overdue), note: stats.overdue ? "Past the due date" : "Nothing is overdue", icon: AlertTriangle },
    { label: "Paid", value: String(stats.paid), note: stats.paid ? `${formatMoney(stats.paidInrMinor, "INR")} · rupee invoices` : "Mark invoices Paid as money arrives", icon: CheckCircle2 },
  ];
  const cards = [
    {
      label: "Total quoted value",
      value: formatMoney(stats.quotedInrMinor, "INR"),
      note: stats.hasNonInr ? "Rupee quotations only" : stats.quotations ? "Across saved quotations" : "No quotations yet",
      icon: Wallet,
      hero: true,
    },
    { label: "Quotations", value: String(stats.quotations), note: "Saved to your account", icon: ReceiptIndianRupee },
    { label: "Proposals", value: String(stats.proposals), note: "Saved to your account", icon: FileText },
    { label: "Clients", value: String(stats.clients), note: "Saved to your account", icon: Users },
  ];

  return (
    <>
      <PageHeader
        title="Overview"
        description="Here is where your quotes stand."
        actions={
          <>
            <ButtonLink href="/quotations/new" variant="secondary">New quotation</ButtonLink>
            <ButtonLink href="/proposals/new" variant="primary">New proposal</ButtonLink>
          </>
        }
      />

      <section aria-label="Key figures" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {cards.map(({ icon: Icon, ...s }) => (
          <div
            key={s.label}
            className={`relative min-w-0 overflow-hidden rounded-lg border p-5 shadow-sm ${
              s.hero ? "border-ink bg-ink text-white" : "border-border bg-surface"
            }`}
            style={
              s.hero
                ? { backgroundImage: "radial-gradient(260px 160px at 100% 0%, rgba(79,70,229,.55), transparent 70%)" }
                : undefined
            }
          >
            <div className="flex items-center justify-between gap-2">
              <div className={`text-xs font-semibold ${s.hero ? "text-[#aeb5cc]" : "text-ink-2"}`}>{s.label}</div>
              <span
                className={`grid size-8 shrink-0 place-items-center rounded-md ${
                  s.hero ? "bg-white/10 text-[#a5b4fc]" : "bg-lavender text-indigo"
                }`}
              >
                <Icon className="size-4" aria-hidden />
              </span>
            </div>
            <div className="num mt-3 truncate font-display text-[26px] font-bold tracking-tight sm:text-[30px]">{s.value}</div>
            <div className={`mt-1 text-xs ${s.hero ? "text-[#aeb5cc]" : "text-ink-3"}`}>{s.note}</div>
          </div>
        ))}
      </section>

      <section aria-label="Pipeline" className="mt-4 grid grid-cols-1 gap-4 min-[480px]:grid-cols-3">
        {pipeline.map(({ icon: Icon, ...s }) => (
          <div key={s.label} className="min-w-0 rounded-lg border border-border bg-surface p-5 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-ink-2">{s.label}</div>
              <span className="grid size-8 shrink-0 place-items-center rounded-md bg-lavender text-indigo">
                <Icon className="size-4" aria-hidden />
              </span>
            </div>
            <div className="num mt-3 truncate font-display text-[26px] font-bold tracking-tight">{s.value}</div>
            <div className="mt-1 truncate text-xs text-ink-3">{s.note}</div>
          </div>
        ))}
      </section>

      {stats.invoices > 0 && (
        <section aria-label="Invoices" className="mt-4 grid grid-cols-1 gap-4 min-[480px]:grid-cols-3">
          {billing.map(({ icon: Icon, ...s }) => (
            <div key={s.label} className="min-w-0 rounded-lg border border-border bg-surface p-5 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-ink-2">{s.label}</div>
                <span className="grid size-8 shrink-0 place-items-center rounded-md bg-lavender text-indigo">
                  <Icon className="size-4" aria-hidden />
                </span>
              </div>
              <div className="num mt-3 truncate font-display text-[26px] font-bold tracking-tight">{s.value}</div>
              <div className="mt-1 truncate text-xs text-ink-3">{s.note}</div>
            </div>
          ))}
        </section>
      )}

      {stats.invoices > 0 && <ReceivedCard received={received} />}

      <SpentCard monthLabel={received.monthLabel} total={spentMonth.amount} count={spentMonth.count} hasAny={spentEver.count > 0} />

      {recent.length > 0 ? (
        <section aria-label="Recent documents" className="mt-8">
          <h2 className="mb-3 text-lg font-bold">Recent documents</h2>
          <DocumentList docs={recent} compact />
        </section>
      ) : (
        <section aria-label="Quick start" className="mt-6 grid gap-4 md:grid-cols-2">
          {actions.map(({ icon: Icon, ...a }) => (
            <Link
              key={a.href}
              href={a.href}
              className="group flex items-start gap-4 rounded-lg border border-border bg-surface p-5 shadow-sm transition-all hover:-translate-y-0.5 hover:border-indigo/40 hover:shadow-md motion-reduce:transition-none motion-reduce:hover:translate-y-0"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-md bg-lavender text-indigo">
                <Icon className="size-5" aria-hidden />
              </span>
              <span className="flex-1">
                <span className="block text-base font-semibold">{a.title}</span>
                <span className="mt-1 block text-sm leading-relaxed text-ink-2">{a.body}</span>
              </span>
              <ArrowRight
                className="mt-1 size-5 text-ink-3 transition-transform group-hover:translate-x-1 group-hover:text-indigo motion-reduce:transition-none"
                aria-hidden
              />
            </Link>
          ))}
        </section>
      )}
    </>
  );
}
