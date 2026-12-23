"use client";

import { createAuthClient } from "better-auth/react";

// Browser-side helper for sign-in, sign-up, sign-out and password reset.
// With no baseURL it talks to the same origin, which works on localhost,
// Vercel previews and production without configuration.
export const authClient = createAuthClient();
