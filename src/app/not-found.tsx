import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { ButtonLink } from "@/components/ui/button";

export const metadata = { title: "Page not found · QuoteCraft AI" };

export default function NotFound() {
  return (
    <main className="grid min-h-screen place-items-center bg-canvas px-4 py-10">
      <div className="w-full max-w-md text-center">
        <Link href="/" aria-label="QuoteCraft AI home" className="mb-8 inline-block">
          <Logo />
        </Link>
        <p className="text-sm font-semibold uppercase tracking-widest text-indigo">Error 404</p>
        <h1 className="mt-3 text-3xl font-extrabold">We could not find that page</h1>
        <p className="mt-3 text-ink-2">
          The link may be mistyped, or the document may have been deleted. Head back to your overview and carry on from there.
        </p>
        <div className="mt-8 flex justify-center gap-3">
          <ButtonLink href="/dashboard">Go to overview</ButtonLink>
          <ButtonLink href="/" variant="secondary">Home page</ButtonLink>
        </div>
      </div>
    </main>
  );
}
