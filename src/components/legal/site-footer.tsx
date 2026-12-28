import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { SITE } from "@/lib/site";

/** The footer of the public pages: sign-in links, the legal pages, who runs the site, and the AI-review reminder. */
export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-canvas">
      <div className="mx-auto flex max-w-280 flex-wrap items-center gap-x-6 gap-y-3 px-6 py-8 text-sm text-ink-3">
        <Link href="/" aria-label="QuoteCraft AI home">
          <Logo />
        </Link>
        <nav aria-label="Account" className="ml-2 flex gap-5 font-medium text-ink-2">
          <Link href="/sign-in" className="hover:text-ink">Log in</Link>
          <Link href="/sign-up" className="hover:text-ink">Sign up</Link>
        </nav>
        <nav aria-label="Legal" className="flex flex-wrap gap-x-5 gap-y-1 font-medium text-ink-2">
          <Link href="/privacy" className="hover:text-ink">Privacy policy</Link>
          <Link href="/terms" className="hover:text-ink">Terms of use</Link>
          <Link href="/contact" className="hover:text-ink">Contact</Link>
        </nav>
        <span className="flex-1" />
        <span>© 2026 {SITE.product}, run by {SITE.operator}</span>
        <span>AI-generated text should always be reviewed before sending to a client.</span>
      </div>
    </footer>
  );
}
