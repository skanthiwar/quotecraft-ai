"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/auth/client";
import { AuthCard, FormMessage, SubmitButton, TextField } from "./form-parts";

export function ResetPasswordForm() {
  const token = useSearchParams().get("token");
  const linkError = useSearchParams().get("error"); // Better Auth adds ?error=INVALID_TOKEN
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  if (!token || linkError) {
    return (
      <AuthCard title="This link is not valid">
        <FormMessage kind="error">The reset link is invalid or has expired. Please request a new one.</FormMessage>
        <p className="mt-5 text-sm">
          <Link href="/forgot-password" className="font-semibold text-link hover:text-link-hover hover:underline">
            Request a new link
          </Link>
        </p>
      </AuthCard>
    );
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const data = new FormData(e.currentTarget);
    const password = String(data.get("password"));
    if (password !== String(data.get("confirm"))) {
      setError("The two passwords do not match.");
      return;
    }
    setPending(true);
    const { error } = await authClient.resetPassword({ newPassword: password, token: token! });
    setPending(false);
    if (error) {
      setError("This link is invalid or has expired. Please request a new one.");
      return;
    }
    setDone(true);
  }

  if (done) {
    return (
      <AuthCard title="Password updated">
        <FormMessage kind="success">Your password has been changed.</FormMessage>
        <p className="mt-5 text-sm">
          <Link href="/sign-in" className="font-semibold text-link hover:text-link-hover hover:underline">
            Sign in with your new password
          </Link>
        </p>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Choose a new password">
      <form onSubmit={onSubmit} className="grid gap-4">
        <TextField label="New password (at least 10 characters)" name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={128} />
        <TextField label="Confirm new password" name="confirm" type="password" autoComplete="new-password" required minLength={10} maxLength={128} />
        {error && <FormMessage kind="error">{error}</FormMessage>}
        <SubmitButton pending={pending}>Update password</SubmitButton>
      </form>
    </AuthCard>
  );
}
