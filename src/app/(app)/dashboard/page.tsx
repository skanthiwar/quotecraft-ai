import { ArrowRight, CheckCircle2, FileText, Percent, ReceiptIndianRupee, Sparkles, Wallet } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { ButtonLink } from "@/components/ui/button";

export const metadata = { title: "Overview · QuoteCraft AI" };

// Real figures arrive in M10 from the database. Until then every value is
// an honest zero or a dash, never fake analytics.
const stats = [
  { label: "Total quoted value", value: "₹0", note: "No quotations yet", icon: Wallet, hero: true },
  { label: "Proposals", value: "0", note: "Created so far", icon: FileText },
  { label: "Accepted", value: "0", note: "Won by your clients", icon: CheckCircle2 },
  { label: "Conversion", value: "–", note: "Accepted ÷ sent", icon: Percent },
];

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

export default function DashboardPage() {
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
        {stats.map(({ icon: Icon, ...s }) => (
          <div
            key={s.label}
            className={`relative overflow-hidden rounded-lg border p-5 shadow-sm ${
              s.hero ? "border-ink bg-ink text-white" : "border-border bg-surface"
            }`}
            style={
              s.hero
                ? { backgroundImage: "radial-gradient(260px 160px at 100% 0%, rgba(79,70,229,.55), transparent 70%)" }
                : undefined
            }
          >
            <div className="flex items-center justify-between">
              <div className={`text-xs font-semibold ${s.hero ? "text-[#aeb5cc]" : "text-ink-2"}`}>{s.label}</div>
              <span
                className={`grid size-8 place-items-center rounded-md ${
                  s.hero ? "bg-white/10 text-[#a5b4fc]" : "bg-lavender text-indigo"
                }`}
              >
                <Icon className="size-4" aria-hidden />
              </span>
            </div>
            <div className="num mt-3 font-display text-[30px] font-bold tracking-tight">{s.value}</div>
            <div className={`mt-1 text-xs ${s.hero ? "text-[#aeb5cc]" : "text-ink-3"}`}>{s.note}</div>
          </div>
        ))}
      </section>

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

      <section className="mt-6 rounded-lg border border-dashed border-border bg-surface p-10 text-center">
        <span className="mx-auto grid size-12 place-items-center rounded-full bg-lavender text-indigo">
          <Sparkles className="size-5" aria-hidden />
        </span>
        <h2 className="mt-4 text-xl font-bold">No saved documents yet</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-ink-2">
          You can already create and download quotations and proposals. Saving them to your account, with recent
          activity shown here, is coming next.
        </p>
      </section>
    </>
  );
}
