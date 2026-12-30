import Link from "next/link";
import { BackToTop } from "@/components/app/back-to-top";
import { Logo } from "@/components/brand/logo";
import { SiteFooter } from "@/components/legal/site-footer";
import { ButtonLink } from "@/components/ui/button";

/** The privacy policy, terms and contact pages: a plain header and the shared footer, open to everyone (no sign-in). */
export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <header className="border-b border-border">
        <div className="mx-auto flex h-16 max-w-280 items-center gap-1 px-3 sm:gap-2 sm:px-6">
          <Link href="/" aria-label="QuoteCraft AI home">
            <Logo />
          </Link>
          <span className="flex-1" />
          <ButtonLink href="/sign-in" variant="ghost" size="sm">Log in</ButtonLink>
          <ButtonLink href="/sign-up" size="sm">Start free</ButtonLink>
        </div>
      </header>
      <main tabIndex={-1} className="flex-1 outline-none">{children}</main>
      <BackToTop />
      <SiteFooter />
    </div>
  );
}
