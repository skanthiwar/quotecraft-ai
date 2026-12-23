import { Suspense } from "react";
import { SignInForm } from "@/components/auth/sign-in-form";

export const metadata = { title: "Sign in · QuoteCraft AI" };

// useSearchParams() inside the form needs a Suspense boundary.
export default function Page() {
  return (
    <Suspense>
      <SignInForm />
    </Suspense>
  );
}
