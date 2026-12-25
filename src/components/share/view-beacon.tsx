"use client";

import { useEffect } from "react";

/**
 * Tells the server this page was really opened, once per page load. Link-preview robots fetch the HTML but never
 * run scripts, so they are never counted. Nothing is shown and a failure is ignored.
 */
export function ViewBeacon({ token }: { token: string }) {
  useEffect(() => {
    fetch(`/api/share/${token}/view`, { method: "POST", keepalive: true }).catch(() => {});
  }, [token]);
  return null;
}
