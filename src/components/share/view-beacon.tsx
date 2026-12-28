"use client";

import { useEffect } from "react";

/**
 * Tells the server this page was really opened, once per page load. Link-preview robots fetch the HTML but never
 * run scripts, so they are never counted. Nothing is shown and a failure is ignored.
 */
export function ViewBeacon({ token, endpoint = `/api/share/${token}/view` }: { token: string; /** Where the count is sent. Defaults to the document endpoint. */ endpoint?: string }) {
  useEffect(() => {
    fetch(endpoint, { method: "POST", keepalive: true }).catch(() => {});
  }, [endpoint]);
  return null;
}
