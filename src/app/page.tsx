import {
  ArrowRight,
  Calculator,
  CheckCircle2,
  FileCheck2,
  FileText,
  GripVertical,
  Lock,
  ReceiptIndianRupee,
  ShieldCheck,
  Sparkles,
  SwatchBook,
} from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { SiteFooter } from "@/components/legal/site-footer";
import { QuotePreviewCard } from "@/components/marketing/quote-preview-card";
import { ButtonLink } from "@/components/ui/button";
import { calculateQuote, formatMoney } from "@/lib/money";

export const metadata = {
  title: "QuoteCraft AI · GST-ready quotes and proposals",
  description:
    "Turn client briefs into professional proposals and GST-ready quotations with exact totals and a polished PDF.",
};

const steps = [
  {
    title: "Describe the work",
    body: "Pick a client, add your line items and rates, or start from a ready-made template. Proposals are written section by section.",
  },
  {
    title: "Get exact, GST-correct totals",
    body: "Discounts and CGST + SGST or IGST are worked out by tested code, to the paisa. They are never guessed by AI.",
  },
  {
    title: "Download a polished PDF",
    body: "One click gives you a clean document with your logo, bank details and page numbers, ready to send to your client.",
  },
];

// A worked example drawn with the REAL money engine, so the marketing page can never show a wrong figure.
const demo = calculateQuote({
  lines: [{ id: "1", quantity: "1", unitPrice: 10_000_000n }],
  discount: { kind: "none" },
  tax: { kind: "gst_intra", rateBps: 1800 },
});
const inr = (v: bigint) => formatMoney(v, "INR");

const proposalSections = ["Executive summary", "Scope of work", "Deliverables", "Estimated timeline", "Payment terms"];

export default function Home() {
  return (
    <div className="bg-white">
      {/* Navigation */}
      <div className="glass sticky top-0 z-30 border-b border-white/60">
        <header className="mx-auto flex h-16 max-w-280 items-center gap-2 px-3 min-[360px]:px-4 sm:gap-8 sm:px-6">
          <Link href="/" aria-label="QuoteCraft AI home">
            <Logo />
          </Link>
          <nav aria-label="Page sections" className="ml-4 hidden items-center gap-5 whitespace-nowrap text-sm font-medium text-ink-2 md:flex lg:gap-7">
            <a href="#how" className="transition-colors hover:text-ink">How it works</a>
            <a href="#features" className="transition-colors hover:text-ink">Features</a>
            <a href="#exact" className="transition-colors hover:text-ink">Exact numbers</a>
          </nav>
          <span className="flex-1" />
          <ButtonLink href="/sign-in" variant="ghost" size="sm" className="max-[360px]:px-2">Log in</ButtonLink>
          <ButtonLink href="/sign-up" size="sm">Start free</ButtonLink>
        </header>
      </div>

      {/* Hero */}
      <section className="relative isolate overflow-hidden bg-canvas">
        {/* Soft moving colour fields + paper grid */}
        <div aria-hidden className="absolute inset-0 -z-10">
          <div className="absolute -right-24 -top-24 size-[520px] rounded-full bg-[#c9a04a]/25 blur-3xl motion-safe:animate-drift" />
          <div className="absolute -left-32 top-40 size-[460px] rounded-full bg-[#3f9a7a]/25 blur-3xl motion-safe:animate-drift [animation-delay:-8s]" />
          <div className="absolute inset-0 bg-grid" />
          <div className="absolute inset-x-0 bottom-0 h-32 bg-linear-to-b from-transparent to-white" />
        </div>

        <div className="mx-auto grid max-w-280 items-center gap-16 px-6 pb-28 pt-16 lg:grid-cols-[1.02fr_1fr] lg:pt-24">
          <div className="motion-safe:animate-fade-up">
            <span className="inline-flex items-center gap-2 rounded-full border border-indigo/15 bg-white/80 py-1.5 pl-2 pr-4 text-xs font-semibold text-indigo-hover shadow-sm backdrop-blur">
              <span className="grid size-5 place-items-center rounded-full bg-ai text-white">
                <Sparkles className="size-3" aria-hidden />
              </span>
              Built for Indian freelancers and agencies
            </span>
            <h1 className="mt-7 text-[46px] font-extrabold leading-[1.02] sm:text-[68px]">
              Client brief in.
              <br />
              <span className="text-gold-grad">GST-ready quote</span> out.
            </h1>
            <p className="mt-6 max-w-lg text-lg leading-relaxed text-ink-2">
              Create professional proposals and quotations with exact totals, correct GST and a polished, branded PDF,
              in minutes instead of hours.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <ButtonLink href="/sign-up" size="lg" className="shadow-glow">
                Create your first quote <ArrowRight className="size-4" aria-hidden />
              </ButtonLink>
              <ButtonLink href="#how" variant="secondary" size="lg">See how it works</ButtonLink>
            </div>
            <ul className="mt-9 flex flex-wrap gap-x-6 gap-y-2 text-sm text-ink-2">
              {["INR and GST built in", "Exact totals, never AI-guessed", "Free during private beta"].map((t) => (
                <li key={t} className="flex items-center gap-1.5">
                  <CheckCircle2 className="size-4 text-success" aria-hidden /> {t}
                </li>
              ))}
            </ul>
          </div>

          {/* Product composition */}
          <div className="relative mx-auto w-full max-w-[520px] motion-safe:animate-fade-up [animation-delay:150ms]">
            <div className="absolute -inset-10 -z-10 rounded-full bg-ai opacity-[0.12] blur-3xl" aria-hidden />
            {/* paper stack for depth */}
            <div className="absolute inset-0 translate-x-4 translate-y-4 rotate-[3deg] rounded-lg border border-border bg-white/70" aria-hidden />
            <div className="absolute inset-0 translate-x-2 translate-y-2 rotate-[1.5deg] rounded-lg border border-border bg-white/85" aria-hidden />
            <QuotePreviewCard className="relative -rotate-[1deg] shadow-glow" />

            <div className="absolute -bottom-9 -left-6 hidden items-center gap-2.5 rounded-md border border-border bg-white px-3.5 py-2.5 text-xs font-semibold shadow-lg motion-safe:animate-float sm:flex">
              <span className="grid size-7 place-items-center rounded-full bg-success-bg text-success-ink">
                <ShieldCheck className="size-4" aria-hidden />
              </span>
              <span>
                Totals verified
                <span className="block font-normal text-ink-3">by the server</span>
              </span>
            </div>
            <div className="absolute -right-4 -top-7 hidden items-center gap-2.5 rounded-md border border-border bg-white px-3.5 py-2.5 text-xs font-semibold shadow-lg motion-safe:animate-float-slow sm:flex">
              <span className="grid size-7 place-items-center rounded-full bg-lavender text-indigo">
                <FileCheck2 className="size-4" aria-hidden />
              </span>
              <span>
                PDF ready
                <span className="block font-normal text-ink-3">branded with your logo</span>
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Audience strip */}
      <section aria-label="Who it is for" className="bg-white">
        <p className="mx-auto max-w-280 px-6 pb-2 text-center text-sm text-ink-3">
          For <strong className="font-semibold text-ink-2">freelancers</strong> ·{" "}
          <strong className="font-semibold text-ink-2">web and app agencies</strong> ·{" "}
          <strong className="font-semibold text-ink-2">design studios</strong> ·{" "}
          <strong className="font-semibold text-ink-2">marketing consultants</strong> ·{" "}
          <strong className="font-semibold text-ink-2">IT service providers</strong>
        </p>
      </section>

      {/* How it works */}
      <section id="how" className="mx-auto max-w-280 scroll-mt-20 px-6 py-24">
        <p className="text-sm font-semibold uppercase tracking-widest text-indigo">How it works</p>
        <h2 className="mt-3 max-w-xl text-4xl font-bold leading-tight">From messy brief to sent quote in three steps</h2>
        <ol className="relative mt-14 grid gap-6 md:grid-cols-3">
          <div aria-hidden className="absolute left-[16%] right-[16%] top-7 hidden border-t-2 border-dashed border-lavender md:block" />
          {steps.map((st, i) => (
            <li key={st.title} className="reveal relative text-center md:px-4">
              <div className="relative mx-auto grid size-14 place-items-center rounded-full bg-ai font-display text-xl font-extrabold text-white shadow-glow ring-8 ring-white">
                {i + 1}
              </div>
              <h3 className="mt-6 text-lg font-semibold">{st.title}</h3>
              <p className="mx-auto mt-2 max-w-xs leading-relaxed text-ink-2">{st.body}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Bento features */}
      <section id="features" className="scroll-mt-20 bg-canvas py-24">
        <div className="mx-auto max-w-280 px-6">
          <p className="text-sm font-semibold uppercase tracking-widest text-indigo">Features</p>
          <h2 className="mt-3 max-w-xl text-4xl font-bold leading-tight">Everything a small studio needs to quote with confidence</h2>

          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-6">
            {/* Exact totals */}
            <div className="reveal overflow-hidden rounded-xl border border-border bg-white p-7 shadow-sm sm:col-span-2 lg:col-span-4">
              <div className="grid size-10 place-items-center rounded-md bg-lavender text-indigo">
                <Calculator className="size-5" aria-hidden />
              </div>
              <h3 className="mt-5 text-xl font-semibold">Totals you can trust</h3>
              <p className="mt-2 max-w-md leading-relaxed text-ink-2">
                Every amount is calculated to the paisa and rounded the standard way. Our server re-checks every total before it goes into a PDF.
              </p>
              <div className="num mt-6 grid gap-2 rounded-lg bg-canvas p-5 text-sm sm:grid-cols-[1fr_auto]">
                <div className="grid gap-1.5 text-ink-2">
                  <div className="flex justify-between gap-8"><span>Taxable amount</span><span className="text-ink">{inr(demo.taxable)}</span></div>
                  {demo.taxLines.map((t) => (
                    <div key={t.label} className="flex justify-between gap-8"><span>{t.label}</span><span className="text-ink">{inr(t.amount)}</span></div>
                  ))}
                  <div className="mt-1 flex justify-between gap-8 border-t border-border pt-2 font-display text-base font-bold text-ink">
                    <span>Total</span><span>{inr(demo.total)}</span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 self-end text-xs font-semibold text-success-ink sm:justify-end">
                  <CheckCircle2 className="size-4" aria-hidden /> Verified
                </div>
              </div>
            </div>

            {/* AI */}
            <div
              className="reveal relative overflow-hidden rounded-xl p-7 text-white shadow-lg sm:col-span-2 lg:col-span-2"
              style={{ background: "linear-gradient(150deg, #003f2c 0%, #00573d 55%, #1f7a5a 100%)" }}
            >
              <div aria-hidden className="absolute -right-10 -top-10 size-44 rounded-full bg-white/15 blur-2xl" />
              <span className="relative rounded-full bg-white/20 px-2.5 py-1 text-[11px] font-semibold">Free during beta</span>
              <div className="relative mt-5 grid size-10 place-items-center rounded-md bg-white/20">
                <Sparkles className="size-5" aria-hidden />
              </div>
              <h3 className="relative mt-5 text-xl font-semibold">AI drafting</h3>
              <p className="relative mt-2 leading-relaxed text-white/85">
                Describe the project and get draft proposal sections and quotation line items. You review and edit everything. AI never writes your prices, payment terms or totals.
              </p>
            </div>

            {/* India */}
            <div className="reveal rounded-xl border border-border bg-white p-7 shadow-sm lg:col-span-2">
              <div className="grid size-10 place-items-center rounded-md bg-lavender text-indigo">
                <ReceiptIndianRupee className="size-5" aria-hidden />
              </div>
              <h3 className="mt-5 text-lg font-semibold">Built for India</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-2">Amounts shown the Indian way, like ₹1,47,500.00. Other currencies and no-tax quotes work too.</p>
              <div className="mt-5 flex flex-wrap gap-2">
                {["CGST", "SGST", "IGST", "GSTIN"].map((t) => (
                  <span key={t} className="rounded-full border border-indigo/20 bg-lavender-soft px-3 py-1 text-xs font-semibold text-indigo-hover">{t}</span>
                ))}
              </div>
            </div>

            {/* Proposals */}
            <div className="reveal rounded-xl border border-border bg-white p-7 shadow-sm lg:col-span-2">
              <div className="grid size-10 place-items-center rounded-md bg-lavender text-indigo">
                <FileText className="size-5" aria-hidden />
              </div>
              <h3 className="mt-5 text-lg font-semibold">Proposals with structure</h3>
              <ul className="mt-4 grid gap-1.5">
                {proposalSections.map((x) => (
                  <li key={x} className="flex items-center gap-2 rounded-sm border border-border bg-canvas px-2.5 py-1.5 text-xs font-medium text-ink-2">
                    <GripVertical className="size-3.5 text-ink-3" aria-hidden /> {x}
                  </li>
                ))}
              </ul>
            </div>

            {/* Branding + privacy stacked */}
            <div className="grid gap-5 sm:col-span-2 sm:grid-cols-2 lg:col-span-2 lg:grid-cols-1">
              <div className="reveal rounded-xl border border-border bg-white p-6 shadow-sm">
                <div className="flex items-center gap-3">
                  <div className="grid size-10 place-items-center rounded-md bg-lavender text-indigo">
                    <SwatchBook className="size-5" aria-hidden />
                  </div>
                  <h3 className="text-base font-semibold">Your brand on every page</h3>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-ink-2">Your logo, address, GSTIN and bank details on every document, so it looks as professional as you are.</p>
              </div>
              <div className="reveal rounded-xl border border-border bg-white p-6 shadow-sm">
                <div className="flex items-center gap-3">
                  <div className="grid size-10 place-items-center rounded-md bg-lavender text-indigo">
                    <Lock className="size-5" aria-hidden />
                  </div>
                  <h3 className="text-base font-semibold">Private by design</h3>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-ink-2">Every account has its own workspace. Your clients and documents are visible only to you.</p>
              </div>
            </div>

            {/* Everyday tools */}
            <div className="reveal rounded-xl border border-border bg-white p-7 shadow-sm sm:col-span-2 lg:col-span-6">
              <h3 className="text-lg font-semibold">And the everyday tools that keep you organised</h3>
              <dl className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  ["Saved clients", "Add a client once. Their address and GSTIN fill in every document, and GST type is suggested for you."],
                  ["Templates", "Start from a ready-made outline, or save your own best quotation or proposal to reuse."],
                  ["Quote status", "Mark each document Draft, Sent, Accepted or Declined and see what is waiting on a reply."],
                  ["Numbered quotations", "Each quotation gets its own number, like QT-2026-0001, plus issue and expiry dates."],
                ].map(([t, d]) => (
                  <div key={t}>
                    <dt className="text-sm font-semibold">{t}</dt>
                    <dd className="mt-1 text-sm leading-relaxed text-ink-2">{d}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </div>
      </section>

      {/* Exact numbers */}
      <section id="exact" className="relative isolate scroll-mt-20 overflow-hidden bg-ink py-24 text-white">
        <div aria-hidden className="absolute inset-0 -z-10" style={{ backgroundImage: "radial-gradient(700px 380px at 90% 0%, rgba(31,122,90,.45), transparent 60%), radial-gradient(500px 360px at 0% 100%, rgba(185,138,46,.22), transparent 60%)" }} />
        <div className="mx-auto grid max-w-280 items-center gap-12 px-6 lg:grid-cols-2">
          <div className="reveal">
            <p className="text-sm font-semibold uppercase tracking-widest text-[#e2c27d]">Exact numbers</p>
            <h2 className="mt-3 text-4xl font-bold leading-tight">AI writes the words. A tested engine does the maths.</h2>
            <p className="mt-5 max-w-lg text-lg leading-relaxed text-[#b3c4bb]">
              A wrong total or tax figure costs you credibility and money. In QuoteCraft AI, prices, discounts and GST are
              calculated by code that is automatically tested, and checked again on our server every time. AI is only
              ever asked to help with wording.
            </p>
          </div>
          <dl className="reveal grid grid-cols-2 gap-4">
            {[
              ["To the paisa", "every amount is calculated exactly"],
              ["Every total", "checked again by our server"],
              ["CGST · SGST · IGST", "the right split, worked out for you"],
              ["Same rule", "for rounding on every line"],
            ].map(([v, l]) => (
              <div key={l} className="rounded-lg border border-white/10 bg-white/5 p-5 backdrop-blur transition-colors hover:border-white/25">
                <dt className="num font-display text-xl font-bold">{v}</dt>
                <dd className="mt-1.5 text-sm text-[#b3c4bb]">{l}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* Your data: what happens to it, said plainly (links to the privacy policy) */}
      <section aria-labelledby="your-data" className="mx-auto max-w-280 px-6 pt-4">
        <div className="rounded-2xl border border-border bg-canvas p-6 sm:p-8">
          <div className="flex items-center gap-2 text-sm font-semibold uppercase tracking-widest text-indigo">
            <ShieldCheck className="size-4" aria-hidden /> Your data
          </div>
          <h2 id="your-data" className="mt-3 text-2xl font-bold leading-tight sm:text-3xl">Your clients’ details stay yours</h2>
          <ul className="mt-4 grid gap-2 text-ink-2 sm:grid-cols-2">
            <li>Each business has its own private workspace. Nobody else can see your documents or clients.</li>
            <li>Download everything we hold, or delete your account and your data, any time from Settings.</li>
            <li>Totals and GST are calculated by our own code, never guessed by AI. AI only drafts the words, and only when you ask.</li>
            <li>We do not sell your data and we run no advertising trackers.</li>
          </ul>
          <p className="mt-4 text-sm text-ink-2">
            Read the <Link href="/privacy" className="font-semibold text-indigo hover:underline">privacy policy</Link> and the <Link href="/terms" className="font-semibold text-indigo hover:underline">terms of use</Link>, or <Link href="/contact" className="font-semibold text-indigo hover:underline">contact us</Link>.
          </p>
        </div>
      </section>

      {/* Final call to action */}
      <section className="mx-auto max-w-280 px-6 py-24">
        <div
          className="reveal relative isolate overflow-hidden rounded-[28px] px-8 py-16 text-center text-white sm:px-16"
          style={{ background: "linear-gradient(135deg, #003f2c 0%, #00573d 55%, #1f7a5a 100%)" }}
        >
          <div aria-hidden className="absolute -left-20 -top-20 -z-10 size-72 rounded-full bg-white/15 blur-3xl motion-safe:animate-drift" />
          <div aria-hidden className="absolute -bottom-24 -right-16 -z-10 size-80 rounded-full bg-[#c9a04a]/30 blur-3xl motion-safe:animate-drift [animation-delay:-9s]" />
          <h2 className="mx-auto max-w-2xl text-4xl font-extrabold leading-tight sm:text-5xl">
            Spend your time on the work, not the paperwork
          </h2>
          <p className="mx-auto mt-4 max-w-md text-lg text-white/80">Free for an introductory period, then a subscription, and we will tell you well before. Your data is always yours to export.</p>
          <div className="mt-9 flex justify-center gap-3">
            <ButtonLink href="/sign-up" variant="light" size="lg">Join the beta <ArrowRight className="size-4" aria-hidden /></ButtonLink>
          </div>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
