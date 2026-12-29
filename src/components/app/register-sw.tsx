"use client";

import { useEffect } from "react";

/**
 * Registers the service worker once the signed-in app has opened. Production only (a worker in development would
 * keep serving old files while you edit), and only where the browser supports workers. It renders nothing.
 */
export function RegisterServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    // updateViaCache: "none" makes the browser check for a new worker file every time, never from its HTTP cache.
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {
      // Not being installable is not an error the person needs to see.
    });
  }, []);
  return null;
}
