import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { getDb, schema, type AppDb } from "@/db";
import { actionEmail, sendEmail, type EmailSender } from "@/lib/email/send-email";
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
}

/**
 * Builds the Better Auth instance. Kept as a factory so tests can pass an
 * in-memory database and capture emails; the app uses getAuth() below.
 */
export function createAuth({ db, baseURL, secret, sendEmail, trustedOrigins, withNextCookies = true }: CreateAuthOptions) {
  return betterAuth({
    baseURL,
    secret,
    trustedOrigins,
    database: drizzleAdapter(db, { provider: "pg", schema }),

    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      maxPasswordLength: 128,
      // Nobody can sign in until they have clicked the link in their email.
      requireEmailVerification: true,
      sendResetPassword: async ({ user, url }) => {
        await sendEmail(
          actionEmail({
            to: user.email,
            subject: "Reset your QuoteCraft AI password",
            intro: "We received a request to reset your password.",
            buttonLabel: "Choose a new password",
            url,
            outro: "If you did not ask for this, you can ignore this email. Your password will not change.",
          }),
        );
      },
    },

    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) => {
        await sendEmail(
          actionEmail({
            to: user.email,
            subject: "Verify your email for QuoteCraft AI",
            intro: `Hi ${user.name}, welcome to QuoteCraft AI. Please confirm your email address.`,
            buttonLabel: "Verify my email",
            url,
            outro: "If you did not create an account, you can ignore this email.",
          }),
        );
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
    auth = createAuth({ db: getDb(), baseURL, trustedOrigins, secret, sendEmail });
  }
  return auth;
}
