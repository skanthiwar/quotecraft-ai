import { Calculator, FileText, Lock, ReceiptIndianRupee, Sparkles, SwatchBook } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { QuotePreviewCard } from "@/components/marketing/quote-preview-card";
import { ButtonLink } from "@/components/ui/button";

export const metadata = {
  title: "QuoteCraft AI · GST-ready quotes and proposals",
  description:
    "Turn client briefs into professional proposals and GST-ready quotations with exact totals and a polished PDF.",
};

const steps = [
  {
    title: "Describe the work",
    body: "Add your client, your line items and your rates. Paste a brief into a proposal and organise it into clear sections.",
  },
  {
    title: "Get exact, GST-correct totals",
    body: "Discounts, CGST + SGST or IGST are calculated by a tested engine in paise, never guessed by AI.",
  },
  {
    title: "Send a polished PDF",
    body: "One click gives you a clean, consistent document with page numbers, ready to send to your client.",
  },
];

const features = [
  {
    icon: ReceiptIndianRupee,
    title: "Built for India, ready for the world",
    body: "INR and lakh-crore formatting, CGST/SGST/IGST, plus other currencies and no-tax quotes.",
  },
  {
    icon: Calculator,
    title: "Totals you can trust",
    body: "Whole-paise maths with half-up rounding. Every figure is re-checked on the server before it reaches a PDF.",
  },
  {
    icon: FileText,
    title: "Proposals with structure",
    body: "Thirteen proven sections from summary to payment terms. Reorder, edit, preview and export.",
  },
  {
    icon: SwatchBook,
    title: "Documents that look the part",
    body: "Crisp typography and consistent layout, so your quote looks as professional as your work.",
  },
  {
    icon: Lock,
    title: "Private by design",
    body: "Every account has its own workspace. Your clients and documents are never visible to anyone else.",
  },
  {
    icon: Sparkles,
    title: "AI drafting",
    body: "Draft scopes and descriptions from a client brief. You review and edit everything.",
    soon: true,
  },
];

export default function Home() {
  return (
    <div className="bg-white">
      {/* Navigation */}
      <header className="mx-auto flex h-18 max-w-280 items-center gap-8 px-6">
        <Link href="/" aria-label="QuoteCraft AI home">
          <Logo />
        </Link>
        <nav aria-label="Page sections" className="ml-4 hidden items-center gap-7 text-sm font-medium text-ink-2 md:flex">
          <a href="#how" className="hover:text-ink">How it works</a>
          <a href="#features" className="hover:text-ink">Features</a>
          <a href="#exact" className="hover:text-ink">Exact numbers</a>
        </nav>
        <span className="flex-1" />
        <ButtonLink href="/sign-in" variant="ghost" size="sm" className="hidden sm:inline-flex">Log in</ButtonLink>
        <ButtonLink href="/sign-up" size="sm">Start free</ButtonLink>
      </header>

      {/* Hero */}
      <section
        className="relative overflow-hidden"
        style={{
          background:
            "radial-gradient(900px 480px at 85% -10%, #E0E7FF 0%, transparent 60%), radial-gradient(600px 400px at -5% 30%, #EEF1FF 0%, transparent 60%), linear-gradient(180deg, #F7F8FC, #FFFFFF)",
        }}
      >
        <div className="mx-auto grid max-w-280 items-center gap-14 px-6 pb-24 pt-14 lg:grid-cols-[1.05fr_1fr] lg:pt-20">
          <div className="motion-safe:animate-fade-up">
            <span className="inline-flex items-center gap-2 rounded-full bg-lavender px-3.5 py-1.5 text-xs font-semibold text-indigo-hover">
              <Sparkles className="size-3.5" aria-hidden /> Built for Indian freelancers and agencies
            </span>
            <h1 className="mt-6 text-[44px] font-extrabold leading-[1.04] sm:text-6xl">
              Client brief in.
              <br />
              <span className="text-ai">GST-ready quote</span> out.
            </h1>
            <p className="mt-6 max-w-lg text-lg leading-relaxed text-ink-2">
              Create professional proposals and quotations with exact totals, correct GST and a polished PDF, in
              minutes instead of hours.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <ButtonLink href="/sign-up" size="lg">Create your first quote</ButtonLink>
              <ButtonLink href="#how" variant="secondary" size="lg">See how it works</ButtonLink>
            </div>
            <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-ink-3">
              {["INR and GST built in", "Exact totals, never AI-guessed", "Free during private beta"].map((t) => (
                <li key={t} className="flex items-center gap-1.5">
                  <span className="font-bold text-success" aria-hidden>✓</span> {t}
                </li>
              ))}
            </ul>
          </div>

          <div className="relative motion-safe:animate-fade-up [animation-delay:150ms]">
            <div className="absolute -inset-6 -z-10 rounded-[32px] bg-ai opacity-[0.08] blur-2xl" aria-hidden />
            <QuotePreviewCard className="rotate-[1.2deg] shadow-glow" />
            <div className="absolute -left-4 bottom-12 hidden rounded-md border border-border bg-white px-3 py-2 text-xs font-semibold shadow-md sm:block">
              <span className="text-success">●</span> GST calculated exactly
            </div>
          </div>
        </div>
      </section>

      {/* Audience strip */}
      <section aria-label="Who it is for" className="border-y border-border bg-white">
        <p className="mx-auto max-w-280 px-6 py-5 text-center text-sm text-ink-3">
          For <strong className="font-semibold text-ink-2">freelancers</strong> ·{" "}
          <strong className="font-semibold text-ink-2">web and app agencies</strong> ·{" "}
          <strong className="font-semibold text-ink-2">design studios</strong> ·{" "}
          <strong className="font-semibold text-ink-2">marketing consultants</strong> ·{" "}
          <strong className="font-semibold text-ink-2">IT service providers</strong>
        </p>
      </section>

      {/* How it works */}
      <section id="how" className="mx-auto max-w-280 scroll-mt-8 px-6 py-24">
        <h2 className="max-w-xl text-4xl font-bold leading-tight">From messy brief to sent quote in three steps</h2>
        <ol className="mt-12 grid gap-5 md:grid-cols-3">
          {steps.map((s, i) => (
            <li key={s.title} className="rounded-lg border border-border bg-surface p-7 shadow-sm">
              <div className="grid size-9 place-items-center rounded-md bg-ink font-display text-sm font-bold text-white">
                {i + 1}
              </div>
              <h3 className="mt-5 text-lg font-semibold">{s.title}</h3>
              <p className="mt-2 leading-relaxed text-ink-2">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Features */}
      <section id="features" className="scroll-mt-8 bg-canvas py-24">
        <div className="mx-auto max-w-280 px-6">
          <h2 className="max-w-xl text-4xl font-bold leading-tight">Everything a small studio needs to quote with confidence</h2>
          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {features.map(({ icon: Icon, title, body, soon }) => (
              <div key={title} className="rounded-lg border border-border bg-white p-6 shadow-sm transition-shadow hover:shadow-md">
                <div className="flex items-center justify-between">
                  <div className="grid size-10 place-items-center rounded-md bg-lavender text-indigo">
                    <Icon className="size-5" aria-hidden />
                  </div>
                  {soon && (
                    <span className="rounded-full bg-ai px-2.5 py-1 text-[11px] font-semibold text-white">Coming soon</span>
                  )}
                </div>
                <h3 className="mt-5 text-base font-semibold">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-2">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Exact numbers */}
      <section id="exact" className="scroll-mt-8 bg-ink py-24 text-white">
        <div className="mx-auto grid max-w-280 items-center gap-12 px-6 lg:grid-cols-2">
          <div>
            <h2 className="text-4xl font-bold leading-tight">AI writes the words. A tested engine does the maths.</h2>
            <p className="mt-5 max-w-lg text-lg leading-relaxed text-[#aeb5cc]">
              A wrong total or tax figure costs you credibility and money. In QuoteCraft AI, prices, discounts and GST are
              calculated in whole paise by code that is automatically tested, and re-checked on the server every time.
              AI is only ever asked to help with wording.
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-4">
            {[
              ["0", "floating-point numbers in money maths"],
              ["100%", "of totals re-verified server-side"],
              ["CGST · SGST · IGST", "split handled for you"],
              ["Half-up", "consistent rounding on every line"],
            ].map(([v, l]) => (
              <div key={l} className="rounded-lg border border-white/10 bg-white/5 p-5">
                <dt className="num font-display text-xl font-bold">{v}</dt>
                <dd className="mt-1.5 text-sm text-[#aeb5cc]">{l}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* Final call to action */}
      <section className="mx-auto max-w-280 px-6 py-24">
        <div
          className="rounded-[28px] px-8 py-16 text-center text-white sm:px-16"
          style={{ background: "linear-gradient(135deg, #4F46E5 0%, #6D3FEA 55%, #7C3AED 100%)" }}
        >
          <h2 className="mx-auto max-w-2xl text-4xl font-extrabold leading-tight">
            Spend your time on the work, not the paperwork
          </h2>
          <p className="mx-auto mt-4 max-w-md text-lg text-white/80">Free during the private beta. Early users help shape the product.</p>
          <div className="mt-8 flex justify-center gap-3">
            <ButtonLink href="/sign-up" variant="light" size="lg">Join the beta</ButtonLink>
          </div>
        </div>
      </section>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-280 flex-wrap items-center gap-x-6 gap-y-3 px-6 py-8 text-sm text-ink-3">
          <Logo />
          <span className="flex-1" />
          <span>© 2026 QuoteCraft AI</span>
          <span>AI-generated text should always be reviewed before sending to a client.</span>
        </div>
      </footer>
    </div>
  );
}
