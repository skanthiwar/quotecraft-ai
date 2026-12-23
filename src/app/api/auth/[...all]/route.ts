import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/lib/auth/auth";

// All Better Auth endpoints live under /api/auth/* (sign-in, sign-up, verify-email, ...).
// The instance is created per call (it is cached inside getAuth) so a missing
// env variable produces a clear error at request time, not at build time.
export function GET(request: Request) {
  return toNextJsHandler(getAuth()).GET(request);
}

export function POST(request: Request) {
  return toNextJsHandler(getAuth()).POST(request);
}
