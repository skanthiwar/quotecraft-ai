import type { Instrumentation } from "next";
import { logEvent } from "@/lib/log";

/**
 * Called by Next.js whenever the server fails to render a page or run a route. We write one structured
 * log line ("level":"error"), which shows up in Vercel's Logs tab and can be searched, alerted on, or
 * forwarded to an error-tracking service (see docs/monitoring.md). Nothing from the request body, cookies
 * or headers is logged, only where it happened and what the error was.
 */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  const message = err instanceof Error ? err.message : String(err);
  const digest = typeof err === "object" && err !== null && "digest" in err ? String((err as { digest: unknown }).digest) : undefined;
  logEvent("error", "request.failed", {
    message: message.slice(0, 300),
    digest,
    method: request.method,
    path: request.path.split("?")[0], // no query string: it can carry tokens
    route: context.routePath,
    routeType: context.routeType,
  });
};
