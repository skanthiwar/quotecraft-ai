"use client";

import Link from "next/link";
import { useState } from "react";
import { authClient } from "@/lib/auth/client";
import { AuthCard, FormMessage, SubmitButton, TextField } from "./form-parts";

export function SignUpForm() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const data = new FormData(e.currentTarget);
    const name = String(data.get("name")).trim();
    const email = String(data.get("email")).trim();
    const password = String(data.get("password"));

    setPending(true);
    const { error } = await authClient.signUp.email({ name, email, password, callbackURL: "/dashboard" });
    setPending(false);

    if (error) {
      setError(error.message ?? "Could not create your account. Please try again.");
      return;
    }
    setSentTo(email);
  }

  if (sentTo) {
    return (
      <AuthCard title="Check your email" subtitle={`We sent a confirmation link to ${sentTo}.`}>
        <FormMessage kind="success">
          Click the link in that email to activate your account. It can take a minute to arrive, so check your spam
          folder too. The link works for 1 hour.
        </FormMessage>
        <p className="mt-5 text-sm text-ink-2">
          Already confirmed your email?{" "}
          <Link href="/sign-in" className="font-semibold text-indigo hover:underline">
            Sign in
          </Link>
        </p>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Create your account" subtitle="Free during the private beta.">
      <form onSubmit={onSubmit} className="grid gap-4">
        <TextField label="Your name" name="name" autoComplete="name" required maxLength={80} />
        <TextField label="Work email" name="email" type="email" autoComplete="email" required />
        <TextField
          label="Password (at least 10 characters)"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          maxLength={128}
        />
        {error && <FormMessage kind="error">{error}</FormMessage>}
        <SubmitButton pending={pending}>Create account</SubmitButton>
      </form>
      <p className="mt-5 text-sm text-ink-2">
        Already have an account?{" "}
        <Link href="/sign-in" className="font-semibold text-indigo hover:underline">
          Sign in
        </Link>
      </p>
    </AuthCard>
  );
}
