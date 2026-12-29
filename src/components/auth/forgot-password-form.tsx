"use client";

import Link from "next/link";
import { useState } from "react";
import { authClient } from "@/lib/auth/client";
import { AuthCard, FormMessage, SubmitButton, TextField } from "./form-parts";
import { captchaMessage, Turnstile, TURNSTILE_SITE_KEY } from "./turnstile";

export function ForgotPasswordForm() {
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [captchaRound, setCaptchaRound] = useState(0);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email")).trim();
    setError(null);
    setPending(true);
    // The answer is the same whether or not the email is registered,
    // so this form cannot be used to discover who has an account.
    const { error } = await authClient.requestPasswordReset(
      { email, redirectTo: "/reset-password" },
      TURNSTILE_SITE_KEY && captcha ? { headers: { "x-captcha-response": captcha } } : undefined,
    );
    setPending(false);
    if (error?.status === 429) {
      setError("Too many requests. Please wait a minute and try again.");
      return;
    }
    if (error && (error.status === 400 || error.status === 403)) {
      setError(captchaMessage);
      setCaptchaRound((n) => n + 1); // tokens work once: get a fresh one
      return;
    }
    setSent(true);
  }

  return (
    <AuthCard title="Reset your password" subtitle="Enter your email and we will send you a reset link.">
      {sent ? (
        <FormMessage kind="success">
          If an account exists for that email, a reset link is on its way. It can be used once and expires in 1 hour.
        </FormMessage>
      ) : (
        <form onSubmit={onSubmit} className="grid gap-4">
          <TextField label="Email" name="email" type="email" autoComplete="email" required />
          <Turnstile onToken={setCaptcha} resetKey={captchaRound} />
          {error && <FormMessage kind="error">{error}</FormMessage>}
          <SubmitButton pending={pending || Boolean(TURNSTILE_SITE_KEY && !captcha)}>Send reset link</SubmitButton>
        </form>
      )}
      <p className="mt-5 text-sm text-ink-2">
        <Link href="/sign-in" className="font-semibold text-link hover:text-link-hover hover:underline">
          Back to sign in
        </Link>
      </p>
    </AuthCard>
  );
}
