import type { Viewport } from "next";
import type { ReactNode } from "react";
import { Suspense } from "react";
import { RoleMobileNav, RoleSidebar } from "@/components/app/role-nav";
import { RegisterServiceWorker } from "@/components/app/register-sw";
import { Topbar } from "@/components/app/topbar";
import { BackToTop } from "@/components/app/back-to-top";
import { FreePlanUsage } from "@/components/billing/free-plan-usage";
import { TrialNotice } from "@/components/billing/trial-notice";
import { requireSession } from "@/lib/auth/session";

// Lets the signed-in app use the full screen when installed; the tab bar and top bar add the matching safe-area padding.
export const viewport: Viewport = { viewportFit: "cover" };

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
      <RegisterServiceWorker />
      {/* The nav reads the current URL (to highlight the active item), which is request-time data. */}
      <Suspense fallback={<div className="hidden w-62 flex-none border-r border-border bg-surface md:block" aria-hidden />}>
        <RoleSidebar />
      </Suspense>
      <div className="min-w-0 flex-1">
        <Topbar />
        <main tabIndex={-1} className="mx-auto max-w-300 px-4 outline-none pb-[calc(6rem+env(safe-area-inset-bottom))] pt-6 md:px-8 md:pb-10 md:pt-8">
          <Suspense fallback={<div className="h-64 animate-pulse rounded-lg bg-lavender-soft" aria-hidden />}>
            <AuthGate>
              <TrialNotice />
              <FreePlanUsage />
              {children}
            </AuthGate>
          </Suspense>
        </main>
      </div>
      <Suspense fallback={null}>
        <RoleMobileNav />
      </Suspense>
      <BackToTop aboveMobileNav />
    </div>
  );
}
