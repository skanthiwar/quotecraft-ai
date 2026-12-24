"use client";

import { Button, ButtonLink } from "@/components/ui/button";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="grid min-h-screen place-items-center bg-canvas px-4 py-10">
      <div className="w-full max-w-md text-center">
        <h1 className="text-3xl font-extrabold">Something went wrong</h1>
        <p className="mt-3 text-ink-2">
          That did not work, and it was not your fault. Your saved documents are safe. Please try again, and if it keeps happening, come back in a few minutes.
        </p>
        <div className="mt-8 flex justify-center gap-3">
          <Button onClick={reset}>Try again</Button>
          <ButtonLink href="/dashboard" variant="secondary">Go to overview</ButtonLink>
        </div>
      </div>
    </main>
  );
}
