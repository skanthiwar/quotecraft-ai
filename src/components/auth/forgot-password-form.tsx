"use client";

import Link from "next/link";
import { useState } from "react";
import { authClient } from "@/lib/auth/client";
import { AuthCard, FormMessage, SubmitButton, TextField } from "./form-parts";

export function ForgotPasswordForm() {
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email")).trim();
    setPending(true);
    // The answer is the same whether or not the email is registered,
    // so this form cannot be used to discover who has an account.
    await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
    setPending(false);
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
          <SubmitButton pending={pending}>Send reset link</SubmitButton>
        </form>
      )}
      <p className="mt-5 text-sm text-ink-2">
        <Link href="/sign-in" className="font-semibold text-indigo hover:underline">
          Back to sign in
        </Link>
      </p>
    </AuthCard>
  );
}
