import type { ReactNode } from "react";
import { Suspense } from "react";
import { MobileNav } from "@/components/app/mobile-nav";
import { Sidebar } from "@/components/app/sidebar";
import { Topbar } from "@/components/app/topbar";
import { requireSession } from "@/lib/auth/session";

/**
 * Real authorisation gate. The proxy only checks that a cookie exists; this
 * validates the session against the database and redirects to /sign-in if it
 * is missing, expired or forged. Wrapped in Suspense because reading the
 * session is request-time work, while the shell around it can be prerendered.
 */
async function AuthGate({ children }: { children: ReactNode }) {
  await requireSession();
  return <>{children}</>;
}

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen">
      <Sidebar />
      <div className="min-w-0 flex-1">
        <Topbar />
        <main className="mx-auto max-w-300 px-4 pb-24 pt-6 md:px-8 md:pb-10 md:pt-8">
          <Suspense fallback={<div className="h-64 animate-pulse rounded-lg bg-lavender-soft" aria-hidden />}>
            <AuthGate>{children}</AuthGate>
          </Suspense>
        </main>
      </div>
      <MobileNav />
    </div>
  );
}
