"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/auth/client";
import { AuthCard, FormMessage, SubmitButton, TextField } from "./form-parts";

/** Only allow redirects back into our own app (blocks open-redirect attacks). */
function safeNext(value: string | null): string {
  return value && value.startsWith("/") && !value.startsWith("//") ? value : "/dashboard";
}

export function SignInForm() {
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
  const [resent, setResent] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setUnverifiedEmail(null);
    setResent(false);
    const data = new FormData(e.currentTarget);
    const email = String(data.get("email")).trim();
    const password = String(data.get("password"));

    setPending(true);
    const { error } = await authClient.signIn.email({ email, password });
    if (error) {
      setPending(false);
      // Decide by the server's error CODE, never by the status number alone:
      // a 403 can also mean "Invalid origin" (a site-address misconfiguration).
      if (error.code === "EMAIL_NOT_VERIFIED") {
        setUnverifiedEmail(email);
        setError("Please confirm your email address first. We sent you a link when you signed up.");
      } else if (error.code === "INVALID_EMAIL_OR_PASSWORD") {
        setError("Incorrect email or password.");
      } else if (error.code === "ACCOUNT_TEMPORARILY_LOCKED" || error.status === 429) {
        // The server's message says how long to wait; the rate limiter's own 429 has a shorter one.
        setError(error.message || "Too many attempts. Please wait a minute and try again.");
      } else {
        setError(`We could not sign you in just now (error: ${error.code ?? error.status}). Please try again in a moment.`);
      }
      return;
    }
    // Full navigation so server components see the new session cookie.
    window.location.assign(next);
  }

  async function resend() {
    if (!unverifiedEmail) return;
    await authClient.sendVerificationEmail({ email: unverifiedEmail, callbackURL: "/dashboard" });
    setResent(true);
  }

  return (
    <AuthCard title="Welcome back" subtitle="Sign in to your QuoteCraft AI account.">
      <form onSubmit={onSubmit} className="grid gap-4">
        <TextField label="Email" name="email" type="email" autoComplete="email" required />
        <div className="grid gap-1.5">
          <TextField label="Password" name="password" type="password" autoComplete="current-password" required />
          <Link href="/forgot-password" className="justify-self-end text-xs font-semibold text-link hover:text-link-hover hover:underline">
            Forgot password?
          </Link>
        </div>
        {error && <FormMessage kind="error">{error}</FormMessage>}
        {unverifiedEmail && !resent && (
          <button type="button" onClick={resend} className="justify-self-start text-sm font-semibold text-link hover:text-link-hover hover:underline">
            Send the confirmation email again
          </button>
        )}
        {resent && <FormMessage kind="success">Done. We have sent the confirmation email again.</FormMessage>}
        <SubmitButton pending={pending}>Sign in</SubmitButton>
      </form>
      <p className="mt-5 text-sm text-ink-2">
        New here?{" "}
        <Link href="/sign-up" className="font-semibold text-link hover:text-link-hover hover:underline">
          Create an account
        </Link>
      </p>
    </AuthCard>
  );
}
