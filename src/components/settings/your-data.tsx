"use client";

import { Download, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { authClient } from "@/lib/auth/client";

/** Download a copy of your data, or delete the account for good. Deleting always asks for the password. */
export function YourData() {
  const id = useId();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      const { error: err } = await authClient.deleteUser({ password });
      if (err) {
        setError(
          err.code === "INVALID_PASSWORD"
            ? "That password is not right. Nothing was deleted."
            : err.status === 429
              ? "Too many attempts. Please wait a minute and try again."
              : "We could not delete the account just now. Nothing was deleted. Please try again.",
        );
        return;
      }
      router.replace("/");
      router.refresh();
    } catch {
      setError("We could not reach the server. Nothing was deleted. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Your data" className="mt-8 rounded-lg border border-border bg-surface p-5 shadow-sm">
      <h2 className="text-lg font-bold">Your data</h2>
      <p className="mt-1 text-xs text-ink-3">Your clients, quotations, proposals and templates belong to you.</p>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <a href="/api/account/export" download className={buttonClasses("secondary", "md")}>
          <Download className="size-4" aria-hidden /> Download my data
        </a>
        <p className="min-w-0 flex-1 basis-56 text-xs text-ink-2">
          A JSON file with your business profile, logo, clients, documents (with their totals), templates and activity. It never includes your password.
        </p>
      </div>

      <div className="mt-6 border-t border-border pt-5">
        <h3 className="text-sm font-bold text-danger-ink">Delete my account</h3>
        <p className="mt-1 text-xs leading-relaxed text-ink-2">
          This permanently removes your account and everything in it: clients, quotations, proposals, templates, your logo and your activity. It cannot be undone. Download your data first if you want to keep a copy.
        </p>
        {!open ? (
          <Button variant="secondary" className="mt-3 border-danger text-danger-ink hover:bg-danger-bg" onClick={() => setOpen(true)}>
            <Trash2 className="size-4" aria-hidden /> Delete my account…
          </Button>
        ) : (
          <div className="mt-3 grid max-w-md gap-3 rounded-md border border-danger bg-danger-bg/40 p-4">
            <label htmlFor={`${id}-pw`} className="grid gap-1.5 text-xs font-semibold text-ink-2">
              Your password
              <input
                id={`${id}-pw`}
                type="password"
                autoComplete="current-password"
                className="h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm font-normal"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <label htmlFor={`${id}-confirm`} className="grid gap-1.5 text-xs font-semibold text-ink-2">
              Type DELETE to confirm
              <input
                id={`${id}-confirm`}
                autoComplete="off"
                className="h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm font-normal"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
              />
            </label>
            {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}
            <div className="flex flex-wrap gap-2">
              <Button
                className="bg-danger! text-white hover:brightness-110"
                disabled={busy || !password || typed.trim() !== "DELETE"}
                onClick={remove}
              >
                {busy ? "Deleting…" : "Delete everything"}
              </Button>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setOpen(false);
                  setPassword("");
                  setTyped("");
                  setError(null);
                }}
              >
                Keep my account
              </Button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
