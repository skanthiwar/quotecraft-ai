import { Check } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";

const points = [
  "GST-ready quotations with exact totals",
  "Structured proposals in minutes",
  "Polished PDFs your clients will trust",
];

// Shared frame for sign-in, sign-up and password pages:
// a branded panel on large screens, a single clean column on mobile.
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <aside
        className="relative hidden flex-col justify-between overflow-hidden bg-ink p-12 text-white lg:flex"
        style={{
          backgroundImage:
            "radial-gradient(600px 400px at 100% 0%, rgba(31,122,90,.5), transparent 60%), radial-gradient(500px 400px at 0% 100%, rgba(185,138,46,.28), transparent 60%)",
        }}
      >
        <Link href="/" aria-label="QuoteCraft AI home">
          <Logo light />
        </Link>

        <div className="max-w-md">
          <h2 className="text-4xl font-extrabold leading-tight">
            Quotes that look as professional as <span className="text-[#e2c27d]">your work</span>.
          </h2>
          <ul className="mt-8 space-y-3.5">
            {points.map((p) => (
              <li key={p} className="flex items-center gap-3 text-[#cfdcd5]">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-white/10 text-[#e2c27d]">
                  <Check className="size-3.5" aria-hidden />
                </span>
                {p}
              </li>
            ))}
          </ul>
        </div>

        <p className="text-sm text-[#8fa39a]">Totals and tax are calculated by tested code, never guessed by AI.</p>
      </aside>

      <main className="flex flex-col items-center justify-center bg-canvas px-4 py-10">
        <Link href="/" aria-label="QuoteCraft AI home" className="mb-6 lg:hidden">
          <Logo />
        </Link>
        <div className="w-full max-w-100 motion-safe:animate-fade-up">{children}</div>
      </main>
    </div>
  );
}
