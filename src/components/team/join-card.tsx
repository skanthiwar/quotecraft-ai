"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

/** The accept button for a signed-in person. The server checks the invitation and that the email matches. */
export function JoinCard({ token }: { token: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function accept() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/team/join", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? "Could not accept the invitation. Please try again.");
        setBusy(false);
        return;
      }
      // A full page load on purpose: the server must see the changed membership and cookie.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/dashboard");
    } catch {
      setError("Network problem. Please try again.");
      setBusy(false);
    }
  }
  return (
    <div>
      <Button onClick={accept} disabled={busy} className="w-full justify-center">{busy ? "Joining…" : "Accept the invitation"}</Button>
      {error && <p role="alert" className="mt-3 text-sm font-medium text-danger">{error}</p>}
    </div>
  );
}
