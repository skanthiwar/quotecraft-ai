import Link from "next/link";
import { Logo } from "@/components/brand/logo";

// Shared frame for sign-in, sign-up and password pages.
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-10">
      <Link href="/" aria-label="QuoteCraft AI home" className="mb-6">
        <Logo />
      </Link>
      <div className="w-full max-w-100">{children}</div>
    </div>
  );
}
