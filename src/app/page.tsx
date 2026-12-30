import {
  ArrowRight,
  Calculator,
  CheckCircle2,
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
import { BackToTop } from "@/components/app/back-to-top";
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

const kicker = "text-xs font-semibold uppercase tracking-[0.18em] text-gold-ink";
const cell = "border-b border-r border-border bg-surface p-7";
const iconBox = "grid size-10 place-items-center rounded-sm border border-border bg-canvas text-gold-ink";

export default function Home() {
  return (
    <div className="bg-canvas">
      {/* Navigation */}
      <div className="sticky top-0 z-30 border-b border-border bg-canvas/92 backdrop-blur">
        <header className="mx-auto flex h-16 max-w-280 items-center gap-2 px-3 min-[360px]:px-4 sm:gap-8 sm:px-6">
          <Link href="/" aria-label="QuoteCraft AI home">
            <Logo />
          </Link>
          <nav aria-label="Page sections" className="ml-4 hidden items-center gap-6 whitespace-nowrap text-sm font-medium text-ink-2 md:flex lg:gap-8">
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
      <section className="mx-auto grid max-w-280 items-center gap-14 px-6 pb-20 pt-14 lg:grid-cols-[1.08fr_0.92fr] lg:gap-16 lg:pb-28 lg:pt-24">
        <div className="motion-safe:animate-fade-up">
          <p className={`${kicker} flex items-center gap-3`}>
            <span aria-hidden className="h-px w-8 bg-gold" />
            For Indian freelancers and agencies
          </p>
          <h1 className="mt-6 text-[46px] leading-[0.98] sm:text-[76px]">
            Client brief in.
            <br />
            <em className="text-gold-grad">GST-ready quote</em> out.
          </h1>
          <p className="mt-7 max-w-lg text-lg leading-relaxed text-ink-2">
            Create professional proposals and quotations with exact totals, correct GST and a polished, branded PDF,
            in minutes instead of hours.
          </p>
          <div className="mt-9 flex flex-wrap gap-3">
            <ButtonLink href="/sign-up" size="lg">
              Create your first quote <ArrowRight className="size-4" aria-hidden />
            </ButtonLink>
            <ButtonLink href="#how" variant="secondary" size="lg">See how it works</ButtonLink>
          </div>
          <ul className="mt-10 grid max-w-lg gap-x-6 gap-y-2 border-t border-border pt-6 text-sm text-ink-2 sm:grid-cols-2">
            {["INR and GST built in", "Exact totals, never AI-guessed", "Free during private beta"].map((t) => (
              <li key={t} className="flex items-center gap-2">
                <CheckCircle2 className="size-4 shrink-0 text-gold-ink" aria-hidden /> {t}
              </li>
            ))}
          </ul>
        </div>

        <div className="mx-auto w-full max-w-[520px] motion-safe:animate-fade-up [animation-delay:150ms]">
          <QuotePreviewCard className="shadow-[10px_10px_0_0_var(--color-border)]" />
          <p className="mt-6 flex items-center gap-2 text-xs text-ink-3">
            <ShieldCheck className="size-4 text-gold-ink" aria-hidden />
            Every figure above is worked out by the same engine that checks your real documents on the server.
          </p>
        </div>
      </section>

      {/* Audience strip */}
      <section aria-label="Who it is for" className="border-y border-border bg-surface">
        <p className="mx-auto max-w-280 px-6 py-5 text-center text-sm text-ink-3">
          For <strong className="font-semibold text-ink-2">freelancers</strong> ·{" "}
          <strong className="font-semibold text-ink-2">web and app agencies</strong> ·{" "}
          <strong className="font-semibold text-ink-2">design studios</strong> ·{" "}
          <strong className="font-semibold text-ink-2">marketing consultants</strong> ·{" "}
          <strong className="font-semibold text-ink-2">IT service providers</strong>
        </p>
      </section>

      {/* How it works */}
      <section id="how" className="mx-auto grid max-w-280 scroll-mt-20 gap-12 px-6 py-24 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20">
        <div>
          <p className={kicker}>How it works</p>
          <h2 className="mt-4 text-4xl leading-tight sm:text-5xl">From messy brief to sent quote in three steps</h2>
        </div>
        <ol className="border-t border-ink">
          {steps.map((st, i) => (
            <li key={st.title} className="reveal grid grid-cols-[auto_1fr] gap-x-6 border-b border-border py-8 sm:gap-x-10">
              <span className="font-display text-5xl font-semibold leading-none text-gold-grad sm:text-6xl" aria-hidden>
                {String(i + 1).padStart(2, "0")}
              </span>
              <div>
                <h3 className="font-display text-2xl font-semibold">{st.title}</h3>
                <p className="mt-2 max-w-md leading-relaxed text-ink-2">{st.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* Features: a ruled grid, like a ledger */}
      <section id="features" className="scroll-mt-20 border-t border-border bg-surface py-24">
        <div className="mx-auto max-w-280 px-6">
          <p className={kicker}>Features</p>
          <h2 className="mt-4 max-w-2xl text-4xl leading-tight sm:text-5xl">Everything a small studio needs to quote with confidence</h2>

          <div className="mt-14 grid border-l border-t border-border sm:grid-cols-2 lg:grid-cols-6">
            {/* Exact totals */}
            <div className={`${cell} sm:col-span-2 lg:col-span-4`}>
              <div className={iconBox}><Calculator className="size-5" aria-hidden /></div>
              <h3 className="mt-5 font-display text-2xl font-semibold">Totals you can trust</h3>
              <p className="mt-2 max-w-md leading-relaxed text-ink-2">
                Every amount is calculated to the paisa and rounded the standard way. Our server re-checks every total before it goes into a PDF.
              </p>
              <div className="num mt-6 grid gap-2 border border-border bg-canvas p-5 text-sm sm:grid-cols-[1fr_auto]">
                <div className="grid gap-1.5 text-ink-2">
                  <div className="flex justify-between gap-8"><span>Taxable amount</span><span className="text-ink">{inr(demo.taxable)}</span></div>
                  {demo.taxLines.map((t) => (
                    <div key={t.label} className="flex justify-between gap-8"><span>{t.label}</span><span className="text-ink">{inr(t.amount)}</span></div>
                  ))}
                  <div className="mt-1 flex justify-between gap-8 border-t border-ink pt-2 font-display text-base font-bold text-ink">
                    <span>Total</span><span>{inr(demo.total)}</span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 self-end text-xs font-semibold text-success-ink sm:justify-end">
                  <CheckCircle2 className="size-4" aria-hidden /> Verified
                </div>
              </div>
            </div>

            {/* AI: the one dark cell */}
            <div className="border-b border-r border-border bg-ink p-7 text-white sm:col-span-2 lg:col-span-2">
              <span className="border border-white/25 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-[#e0a77a]">Free during beta</span>
              <div className="mt-5 grid size-10 place-items-center rounded-sm border border-white/20 text-[#e0a77a]">
                <Sparkles className="size-5" aria-hidden />
              </div>
              <h3 className="mt-5 font-display text-2xl font-semibold">AI drafting</h3>
              <p className="mt-2 leading-relaxed text-[#d8d2c6]">
                Describe the project and get draft proposal sections and quotation line items. You review and edit everything. AI never writes your prices, payment terms or totals.
              </p>
            </div>

            {/* India */}
            <div className={`${cell} lg:col-span-2`}>
              <div className={iconBox}><ReceiptIndianRupee className="size-5" aria-hidden /></div>
              <h3 className="mt-5 font-display text-xl font-semibold">Built for India</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-2">Amounts shown the Indian way, like ₹1,47,500.00. Other currencies and no-tax quotes work too.</p>
              <div className="mt-5 flex flex-wrap gap-2">
                {["CGST", "SGST", "IGST", "GSTIN"].map((t) => (
                  <span key={t} className="border border-border bg-canvas px-2.5 py-1 text-xs font-semibold tracking-wide text-ink-2">{t}</span>
                ))}
              </div>
            </div>

            {/* Proposals */}
            <div className={`${cell} lg:col-span-2`}>
              <div className={iconBox}><FileText className="size-5" aria-hidden /></div>
              <h3 className="mt-5 font-display text-xl font-semibold">Proposals with structure</h3>
              <ul className="mt-4 grid gap-1.5">
                {proposalSections.map((x) => (
                  <li key={x} className="flex items-center gap-2 border border-border bg-canvas px-2.5 py-1.5 text-xs font-medium text-ink-2">
                    <GripVertical className="size-3.5 text-ink-3" aria-hidden /> {x}
                  </li>
                ))}
              </ul>
            </div>

            {/* Branding + privacy */}
            <div className="grid sm:col-span-2 sm:grid-cols-2 lg:col-span-2 lg:grid-cols-1">
              <div className={cell}>
                <div className="flex items-center gap-3">
                  <div className={iconBox}><SwatchBook className="size-5" aria-hidden /></div>
                  <h3 className="font-display text-lg font-semibold">Your brand on every page</h3>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-ink-2">Your logo, address, GSTIN and bank details on every document, so it looks as professional as you are.</p>
              </div>
              <div className={cell}>
                <div className="flex items-center gap-3">
                  <div className={iconBox}><Lock className="size-5" aria-hidden /></div>
                  <h3 className="font-display text-lg font-semibold">Private by design</h3>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-ink-2">Every account has its own workspace. Your clients and documents are visible only to you.</p>
              </div>
            </div>

            {/* Everyday tools */}
            <div className={`${cell} sm:col-span-2 lg:col-span-6`}>
              <h3 className="font-display text-xl font-semibold">And the everyday tools that keep you organised</h3>
              <dl className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  ["Saved clients", "Add a client once. Their address and GSTIN fill in every document, and GST type is suggested for you."],
                  ["Templates", "Start from a ready-made outline, or save your own best quotation or proposal to reuse."],
                  ["Quote status", "Mark each document Draft, Sent, Accepted or Declined and see what is waiting on a reply."],
                  ["Numbered quotations", "Each quotation gets its own number, like QT-2026-0001, plus issue and expiry dates."],
                ].map(([t, d]) => (
                  <div key={t} className="border-t border-ink pt-3">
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
      <section id="exact" className="scroll-mt-20 bg-ink py-24 text-white">
        <div className="mx-auto grid max-w-280 items-center gap-12 px-6 lg:grid-cols-2">
          <div className="reveal">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#e0a77a]">Exact numbers</p>
            <h2 className="mt-4 text-4xl leading-tight sm:text-5xl">AI writes the words. A tested engine does the maths.</h2>
            <p className="mt-5 max-w-lg text-lg leading-relaxed text-[#bdb6a8]">
              A wrong total or tax figure costs you credibility and money. In QuoteCraft AI, prices, discounts and GST are
              calculated by code that is automatically tested, and checked again on our server every time. AI is only
              ever asked to help with wording.
            </p>
          </div>
          <dl className="reveal grid grid-cols-2 border-l border-t border-white/15">
            {[
              ["To the paisa", "every amount is calculated exactly"],
              ["Every total", "checked again by our server"],
              ["CGST · SGST · IGST", "the right split, worked out for you"],
              ["Same rule", "for rounding on every line"],
            ].map(([v, l]) => (
              <div key={l} className="border-b border-r border-white/15 p-5">
                <dt className="num font-display text-xl font-semibold">{v}</dt>
                <dd className="mt-1.5 text-sm text-[#bdb6a8]">{l}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* Your data: what happens to it, said plainly (links to the privacy policy) */}
      <section aria-labelledby="your-data" className="mx-auto max-w-280 px-6 pt-20">
        <div className="border border-border bg-surface p-6 sm:p-8">
          <div className={`flex items-center gap-2 ${kicker}`}>
            <ShieldCheck className="size-4" aria-hidden /> Your data
          </div>
          <h2 id="your-data" className="mt-3 text-2xl leading-tight sm:text-3xl">Your clients’ details stay yours</h2>
          <ul className="mt-4 grid gap-2 text-ink-2 sm:grid-cols-2">
            <li>Each business has its own private workspace. Nobody else can see your documents or clients.</li>
            <li>Download everything we hold, or delete your account and your data, any time from Settings.</li>
            <li>Totals and GST are calculated by our own code, never guessed by AI. AI only drafts the words, and only when you ask.</li>
            <li>We do not sell your data and we run no advertising trackers.</li>
          </ul>
          <p className="mt-4 text-sm text-ink-2">
            Read the <Link href="/privacy" className="font-semibold text-link underline underline-offset-2 hover:text-link-hover">privacy policy</Link> and the <Link href="/terms" className="font-semibold text-link underline underline-offset-2 hover:text-link-hover">terms of use</Link>, or <Link href="/contact" className="font-semibold text-link underline underline-offset-2 hover:text-link-hover">contact us</Link>.
          </p>
        </div>
      </section>

      {/* Final call to action */}
      <section className="mx-auto max-w-280 px-6 py-24">
        <div className="reveal flex flex-col gap-8 border-t-4 border-ink bg-surface px-7 py-12 sm:px-12 md:flex-row md:items-center md:justify-between">
          <div className="max-w-xl">
            <h2 className="text-4xl leading-tight sm:text-5xl">Spend your time on the work, not the paperwork</h2>
            <p className="mt-4 text-lg text-ink-2">Free for an introductory period, then a subscription, and we will tell you well before. Your data is always yours to export.</p>
          </div>
          <ButtonLink href="/sign-up" size="lg" className="shrink-0">Join the beta <ArrowRight className="size-4" aria-hidden /></ButtonLink>
        </div>
      </section>

      <SiteFooter />
      <BackToTop />
    </div>
  );
}
