"use client";

import { useEffect, useRef } from "react";

/** Cloudflare Turnstile's public "site key". Empty = the security check is switched off (local development). */
export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

interface TurnstileApi {
  render(el: HTMLElement, options: Record<string, unknown>): string;
  remove(widgetId: string): void;
}
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let scriptPromise: Promise<void> | undefined;
function loadScript(): Promise<void> {
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      scriptPromise = undefined; // allow a retry
      reject(new Error("Could not load the security check"));
    };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

/**
 * The "are you human" check. Calls `onToken` with a one-time token when the visitor passes, and with null when
 * it expires or fails. Tokens can be used once, so bump `resetKey` after every submit to get a fresh one.
 * Renders nothing when no site key is configured.
 */
export function Turnstile({ onToken, resetKey = 0 }: { onToken: (token: string | null) => void; resetKey?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const callback = useRef(onToken);
  useEffect(() => {
    callback.current = onToken;
  });

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY) return;
    let widgetId: string | undefined;
    let cancelled = false;
    loadScript()
      .then(() => {
        if (cancelled || !box.current || !window.turnstile) return;
        widgetId = window.turnstile.render(box.current, {
          sitekey: TURNSTILE_SITE_KEY,
          callback: (t: string) => callback.current(t),
          "expired-callback": () => callback.current(null),
          "error-callback": () => callback.current(null),
        });
      })
      .catch(() => callback.current(null));
    return () => {
      cancelled = true;
      callback.current(null);
      if (widgetId && window.turnstile) window.turnstile.remove(widgetId);
    };
  }, [resetKey]);

  if (!TURNSTILE_SITE_KEY) return null;
  return <div ref={box} className="min-h-16.25" aria-label="Security check" />;
}

/** Message for a failed security check, from Better Auth's error code. */
export const CAPTCHA_ERROR_CODES = ["VERIFICATION_FAILED", "MISSING_RESPONSE", "UNKNOWN_ERROR"];
export const captchaMessage = "We could not confirm you are a real person. Please wait for the security check to finish and try again.";
