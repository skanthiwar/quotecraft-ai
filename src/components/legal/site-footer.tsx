import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { SITE } from "@/lib/site";

const link = "inline-block py-1.5 text-sm font-medium text-[#b3c4bb] transition-colors hover:text-white";
const heading = "text-xs font-semibold uppercase tracking-widest text-[#e2c27d]";

/**
 * The footer of the public pages: who we are, sign-in links, the legal pages, who runs the site, and the AI-review reminder.
 * On a phone it is one column for the brand and two short columns of links, so nothing wraps awkwardly down to 320 px;
 * from 640 px up it becomes three columns. Links are at least 40 px tall to tap, and the bottom padding respects the
 * home-indicator area of newer phones.
 */
export function SiteFooter() {
  return (
    <footer className="bg-ink text-[#b3c4bb]">
      <div aria-hidden className="h-px bg-linear-to-r from-transparent via-gold/70 to-transparent" />
      <div className="mx-auto max-w-280 px-5 pt-10 sm:px-6" style={{ paddingBottom: "max(2rem, env(safe-area-inset-bottom))" }}>
        <div className="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-[1.4fr_1fr_1fr] sm:gap-x-10">
          <div className="col-span-2 min-w-0 sm:col-span-1">
            <Link href="/" aria-label="QuoteCraft AI home" className="inline-block">
              <Logo light />
            </Link>
            <p className="mt-3 max-w-xs text-sm leading-relaxed">GST-ready quotations, proposals and invoices for Indian freelancers and small agencies.</p>
          </div>
          <nav aria-label="Account" className="min-w-0">
            <p className={heading}>Account</p>
            <ul className="mt-2">
              <li><Link href="/sign-in" className={link}>Log in</Link></li>
              <li><Link href="/sign-up" className={link}>Sign up</Link></li>
            </ul>
          </nav>
          <nav aria-label="Legal" className="min-w-0">
            <p className={heading}>Legal</p>
            <ul className="mt-2">
              <li><Link href="/privacy" className={link}>Privacy policy</Link></li>
              <li><Link href="/terms" className={link}>Terms of use</Link></li>
              <li><Link href="/contact" className={link}>Contact</Link></li>
            </ul>
          </nav>
        </div>
        <div className="mt-8 flex flex-col gap-1.5 border-t border-white/10 pt-6 text-xs leading-relaxed text-[#8fa39a] sm:flex-row sm:justify-between sm:gap-6">
          <span>© 2026 {SITE.product}, run by {SITE.operator}</span>
          <span className="sm:text-right">AI-generated text should always be reviewed before sending to a client.</span>
        </div>
      </div>
    </footer>
  );
}
