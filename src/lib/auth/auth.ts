import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { captcha } from "better-auth/plugins";
import { eq } from "drizzle-orm";
import { getDb, schema, type AppDb } from "@/db";
import { clientIp, recordAuditForUser } from "@/lib/audit";
import { logEvent } from "@/lib/log";
import { clearFailures, lockMessage, lockStatus, recordFailure } from "./lockout";
import { sendEmail, type EmailSender } from "@/lib/email/send-email";
import { resetPasswordEmail, verificationEmail } from "@/lib/email/templates";
import { hasOpenOfferFrom } from "@/lib/team/ownership";
import { hasOtherMembers } from "@/lib/team/repo";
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
  /**
   * Cloudflare Turnstile secret key. When set, sign-up and password-reset requests must carry a valid
   * Turnstile token (header x-captcha-response). Unset = no captcha (local development, tests).
   */
  captchaSecretKey?: string;
}

/**
 * Builds the Better Auth instance. Kept as a factory so tests can pass an
 * in-memory database and capture emails; the app uses getAuth() below.
 */
export function createAuth({ db, baseURL, secret, sendEmail, trustedOrigins, withNextCookies = true, rateLimit = false, captchaSecretKey }: CreateAuthOptions) {
  return betterAuth({
    baseURL,
    secret,
    trustedOrigins,
    database: drizzleAdapter(db, { provider: "pg", schema }),
    rateLimit: { enabled: rateLimit, storage: "database", customRules: { "/delete-user": { window: 60, max: 5 } } },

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
      // A password change is the most important thing to be able to see in the activity log.
      onPasswordReset: async ({ user }, request) => {
        await clearFailures(db, user.email); // they just proved ownership by email: lift any sign-in pause
        await recordAuditForUser(db, user.id, "auth.password_reset", "Password was reset", request ? clientIp(request.headers) : null);
      },
    },

    user: {
      // "Delete my account". Always asks for the password (see the before-hook below). The workspace is
      // removed first because it holds the user with ON DELETE RESTRICT; deleting it removes every
      // client, document, template, logo, activity row and AI counter that hangs off it.
      deleteUser: {
        enabled: true,
        beforeDelete: async (u) => {
          // An owner with teammates would wipe the whole team's data by deleting the account, so they must remove the team first.
          const owned = await db.select({ id: schema.workspaces.id }).from(schema.workspaces).where(eq(schema.workspaces.ownerUserId, u.id));
          for (const w of owned) {
            if (await hasOpenOfferFrom(db, u.id)) {
              throw new APIError("BAD_REQUEST", { code: "OWNERSHIP_OFFER_OPEN", message: "You have offered this workspace to someone and they have not answered yet. Cancel the offer in Settings, then delete your account." });
            }
            if (await hasOtherMembers(db, w.id)) {
              throw new APIError("BAD_REQUEST", { code: "TEAM_EXISTS", message: "Your workspace still has team members. Remove them in Settings, then delete your account." });
            }
          }
          await db.delete(schema.workspaces).where(eq(schema.workspaces.ownerUserId, u.id));
          logEvent("info", "account.deleted", {});
        },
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
                .values({ name: `${createdUser.name}'s workspace`, ownerUserId: createdUser.id, numberStyle: "financial" })
                .returning({ id: schema.workspaces.id });
              await tx
                .insert(schema.workspaceMembers)
                .values({ workspaceId: workspace.id, userId: createdUser.id, role: "owner" });
            });
          },
        },
      },
    },

    hooks: {
      // Before sign-in: refuse while this email is paused for too many wrong passwords.
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === "/delete-user") {
          // Deleting an account is permanent: a signed-in browser alone is not enough, the password is required.
          const password = typeof ctx.body?.password === "string" ? ctx.body.password : "";
          if (!password) throw new APIError("BAD_REQUEST", { code: "PASSWORD_REQUIRED", message: "Please enter your password to delete your account." });
          return;
        }
        if (ctx.path !== "/sign-in/email") return;
        const email = typeof ctx.body?.email === "string" ? ctx.body.email : "";
        if (!email) return;
        const status = await lockStatus(db, email);
        if (!status.locked) return;
        logEvent("warn", "auth.sign_in_blocked_locked", { retryAfterSec: status.retryAfterSec });
        throw new APIError("TOO_MANY_REQUESTS", { code: "ACCOUNT_TEMPORARILY_LOCKED", message: lockMessage(status.retryAfterSec) });
      }),

      // After the request: count wrong passwords, clear on success, and keep the activity log.
      after: createAuthMiddleware(async (ctx) => {
        const ip = ctx.request ? clientIp(ctx.request.headers) : null;
        if (ctx.path === "/sign-in/email") {
          const email = typeof ctx.body?.email === "string" ? ctx.body.email : "";
          const session = ctx.context.newSession;
          if (session) {
            await clearFailures(db, session.user.email);
            await recordAuditForUser(db, session.user.id, "auth.sign_in", "Signed in", ip);
            return;
          }
          const returned = ctx.context.returned;
          const code = returned instanceof APIError ? (returned.body as { code?: string } | undefined)?.code : undefined;
          if (code === "INVALID_EMAIL_OR_PASSWORD" && email) {
            const justLocked = await recordFailure(db, email);
            const [u] = await db.select({ id: schema.user.id }).from(schema.user).where(eq(schema.user.email, email.trim().toLowerCase())).limit(1);
            if (u) {
              await recordAuditForUser(db, u.id, justLocked ? "auth.locked" : "auth.sign_in_failed", justLocked ? "Sign-in paused after repeated wrong passwords" : "Wrong password entered", ip);
            }
            logEvent("warn", justLocked ? "auth.locked" : "auth.sign_in_failed", { knownUser: Boolean(u) });
          }
        } else if (ctx.path === "/request-password-reset" && !(ctx.context.returned instanceof APIError)) {
          const email = typeof ctx.body?.email === "string" ? ctx.body.email : "";
          const [u] = email ? await db.select({ id: schema.user.id }).from(schema.user).where(eq(schema.user.email, email.trim().toLowerCase())).limit(1) : [];
          if (u) await recordAuditForUser(db, u.id, "auth.password_reset_requested", "A password reset email was requested", ip);
        }
      }),
    },

    plugins: [
      ...(captchaSecretKey
        ? [captcha({ provider: "cloudflare-turnstile", secretKey: captchaSecretKey, endpoints: ["/sign-up/email", "/request-password-reset"] })]
        : []),
      ...(withNextCookies ? [nextCookies()] : []),
    ],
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
    auth = createAuth({ db: getDb(), baseURL, trustedOrigins, secret, sendEmail, rateLimit: process.env.NODE_ENV === "production",
      captchaSecretKey: process.env.TURNSTILE_SECRET_KEY || undefined,
    });
  }
  return auth;
}
