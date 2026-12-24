import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { getDb, schema, type AppDb } from "@/db";
import { sendEmail, type EmailSender } from "@/lib/email/send-email";
import { resetPasswordEmail, verificationEmail } from "@/lib/email/templates";
import { resolveAppUrls } from "./urls";

export interface CreateAuthOptions {
  db: AppDb;
  baseURL: string;
  secret: string;
  sendEmail: EmailSender;
  /** Extra addresses allowed to call the auth API (other addresses of this same deployment). */
  trustedOrigins?: string[];
  /** true in the real app (lets server actions set cookies); false in tests, which run outside a request. */
  withNextCookies?: boolean;
  /**
   * Limits sign-in, sign-up and email requests per IP address (Better Auth's built-in rules, for example
   * 3 sign-in attempts per 10 seconds). Counted in the database so it holds across serverless instances.
   * Off in tests, where every request would share one address.
   */
  rateLimit?: boolean;
}

/**
 * Builds the Better Auth instance. Kept as a factory so tests can pass an
 * in-memory database and capture emails; the app uses getAuth() below.
 */
export function createAuth({ db, baseURL, secret, sendEmail, trustedOrigins, withNextCookies = true, rateLimit = false }: CreateAuthOptions) {
  return betterAuth({
    baseURL,
    secret,
    trustedOrigins,
    database: drizzleAdapter(db, { provider: "pg", schema }),
    rateLimit: { enabled: rateLimit, storage: "database" },

    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      maxPasswordLength: 128,
      // Nobody can sign in until they have clicked the link in their email.
      requireEmailVerification: true,
      // The reset email promises "1 hour"; keep this value in sync with templates.ts.
      resetPasswordTokenExpiresIn: 60 * 60,
      sendResetPassword: async ({ user, url }) => {
        await sendEmail(resetPasswordEmail({ to: user.email, name: user.name, url }));
      },
    },

    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      // The verification email promises "1 hour"; keep this value in sync with templates.ts.
      expiresIn: 60 * 60,
      sendVerificationEmail: async ({ user, url }) => {
        await sendEmail(verificationEmail({ to: user.email, name: user.name, url }));
      },
    },

    databaseHooks: {
      user: {
        create: {
          // Every new user gets a personal workspace. All their data hangs off it.
          after: async (createdUser) => {
            await db.transaction(async (tx) => {
              const [workspace] = await tx
                .insert(schema.workspaces)
                .values({ name: `${createdUser.name}'s workspace`, ownerUserId: createdUser.id })
                .returning({ id: schema.workspaces.id });
              await tx
                .insert(schema.workspaceMembers)
                .values({ workspaceId: workspace.id, userId: createdUser.id, role: "owner" });
            });
          },
        },
      },
    },

    plugins: withNextCookies ? [nextCookies()] : [],
  });
}

export type Auth = ReturnType<typeof createAuth>;

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. See .env.example.`);
  return value;
}

let auth: Auth | undefined;

/** The app-wide instance. Created lazily so `next build` needs no secrets. */
export function getAuth(): Auth {
  if (!auth) {
    const secret = requiredEnv("AUTH_SECRET");
    if (secret.length < 32) throw new Error("AUTH_SECRET must be at least 32 characters.");
    const { baseURL, trustedOrigins } = resolveAppUrls(process.env);
    // Local development is not rate limited (it would only get in the way); production always is.
    auth = createAuth({ db: getDb(), baseURL, trustedOrigins, secret, sendEmail, rateLimit: process.env.NODE_ENV === "production" });
  }
  return auth;
}
