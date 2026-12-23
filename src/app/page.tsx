import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

// Temporary home page: proves the design tokens, fonts and components work.
// It is replaced by the real landing page in a later milestone.
export default function Home() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-16">
      <Logo />
      <h1 className="mt-10 text-5xl font-extrabold leading-tight">
        Client brief in.
        <br />
        <span className="text-ai">GST-ready quote</span> out.
      </h1>
      <p className="mt-5 max-w-md text-lg text-ink-2">
        Foundation check: design tokens, fonts and base components are wired
        into the real app.
      </p>

      <div className="mt-8 flex flex-wrap gap-3">
        <Link
          href="/dashboard"
          className="inline-flex h-12 items-center rounded-sm bg-ink px-6 text-[15px] font-semibold text-white hover:bg-ink-2"
        >
          Open the app shell →
        </Link>
        <Button size="lg">Create your first quote</Button>
        <Button size="lg" variant="secondary">
          See how it works
        </Button>
        <Button size="lg" variant="ai">
          ✦ Generate with AI
        </Button>
      </div>

      <div className="mt-10 rounded-lg border border-border bg-surface p-6 shadow-sm">
        <h2 className="text-xl font-bold">Statuses and figures</h2>
        <div className="mt-4 flex flex-wrap gap-2">
          <StatusBadge status="draft" />
          <StatusBadge status="sent" />
          <StatusBadge status="accepted" />
          <StatusBadge status="rejected" />
          <StatusBadge status="expired" />
        </div>
        <p className="num mt-5 text-2xl font-semibold">₹1,84,965.00</p>
      </div>
    </main>
  );
}
