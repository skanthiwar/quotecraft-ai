import { ArrowRight, FileText, Folder, ReceiptIndianRupee, Wallet } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { DocumentList } from "@/components/documents/document-list";
import { ButtonLink } from "@/components/ui/button";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/session";
import { getDashboardStats, listDocuments } from "@/lib/documents/repo";
import { formatMoney } from "@/lib/money";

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
  const [stats, recent] = await Promise.all([
    getDashboardStats(db, session.workspaceId),
    listDocuments(db, session.workspaceId, null, 5),
  ]);

  // Every figure below is a real count or sum of what is saved. There is no
  // sent/accepted tracking yet, so nothing about those is shown.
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
    { label: "Documents", value: String(stats.quotations + stats.proposals), note: "In total", icon: Folder },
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
