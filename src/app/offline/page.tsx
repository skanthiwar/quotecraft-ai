import { Logo } from "@/components/brand/logo";
import { RetryButton } from "@/components/app/retry-button";

export const metadata = { title: "You are offline · QuoteCraft AI", robots: { index: false, follow: false } };

/**
 * Shown by the app's service worker when a page cannot be reached because there is no connection. It holds no
 * personal data (it is a public, identical page for everyone) so it is safe to keep on the device.
 */
export default function OfflinePage() {
  return (
    <main className="grid min-h-screen place-items-center bg-canvas px-4 py-10">
      <div className="w-full max-w-md text-center">
        <span className="mb-8 inline-block">
          <Logo />
        </span>
        <p className="text-sm font-semibold uppercase tracking-widest text-indigo">Offline</p>
        <h1 className="mt-3 text-3xl font-extrabold">You are offline</h1>
        <p className="mt-3 text-ink-2">
          QuoteCraft needs an internet connection to show and save your documents, so nothing can be opened right now. Nothing you did before has been lost.
        </p>
        <div className="mt-8 flex justify-center">
          <RetryButton />
        </div>
      </div>
    </main>
  );
}
