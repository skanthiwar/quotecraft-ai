/**
 * Looks at the site's settings (environment variables) and lists what is missing or half-set. It only ever
 * reports variable NAMES and plain-words advice, never a value, so the result is safe to log.
 * The daily job logs it, so a forgotten setting shows up in Vercel's Logs instead of failing silently.
 */
export interface ConfigProblem {
  name: string;
  /** Plain-words advice. */
  message: string;
  /** "must" = something important will not work; "should" = recommended before real customers. */
  level: "must" | "should";
}

type Env = Record<string, string | undefined>;

const has = (v: string | undefined) => !!v && v.trim().length > 0;

export function configProblems(env: Env, production: boolean): ConfigProblem[] {
  const out: ConfigProblem[] = [];
  const add = (name: string, level: ConfigProblem["level"], message: string) => out.push({ name, level, message });

  if (!has(env.DATABASE_URL)) add("DATABASE_URL", "must", "The database address is not set.");
  if (!has(env.AUTH_SECRET) || env.AUTH_SECRET!.length < 32) add("AUTH_SECRET", "must", "Sign-in needs a secret of at least 32 characters.");

  const appUrl = env.NEXT_PUBLIC_APP_URL;
  if (!has(appUrl)) add("NEXT_PUBLIC_APP_URL", "must", "The public site address is not set, so links in emails may be wrong.");
  else if (production && (!appUrl!.startsWith("https://") || /localhost|127\.0\.0\.1/.test(appUrl!))) add("NEXT_PUBLIC_APP_URL", "must", "On the live site this must be the real https address, not localhost.");

  if (!has(env.CRON_SECRET) || env.CRON_SECRET!.length < 16) add("CRON_SECRET", "must", "The daily job (repeating invoices, reminders, summaries) refuses to run without a secret of 16+ characters.");

  const resend = has(env.RESEND_API_KEY);
  const from = has(env.EMAIL_FROM);
  if (resend !== from) add(resend ? "EMAIL_FROM" : "RESEND_API_KEY", "must", "Email is only half set up: it needs both RESEND_API_KEY and EMAIL_FROM.");
  else if (!resend) add("RESEND_API_KEY", "should", "Email is switched off, so invoices, reminders and receipts cannot be emailed.");
  else if (production && /resend\.dev/i.test(env.EMAIL_FROM ?? "")) add("EMAIL_FROM", "must", "The sender is Resend's test address, which only delivers to your own inbox. Verify your own domain and use it.");

  const rzp = ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_PLAN_ID_PRO", "RAZORPAY_WEBHOOK_SECRET"];
  const rzpSet = rzp.filter((k) => has(env[k]));
  if (rzpSet.length > 0 && rzpSet.length < rzp.length) {
    for (const k of rzp) if (!has(env[k])) add(k, "must", "Billing is only half set up: all four RAZORPAY_ values are needed, otherwise it stays off.");
  }

  if (has(env.GATEWAY_ENCRYPTION_KEY) && env.GATEWAY_ENCRYPTION_KEY!.length < 32) add("GATEWAY_ENCRYPTION_KEY", "must", "The encryption key for owners' Razorpay keys must be at least 32 characters.");
  else if (!has(env.GATEWAY_ENCRYPTION_KEY)) add("GATEWAY_ENCRYPTION_KEY", "should", "Without it owners cannot connect their own Razorpay for Pay now.");

  if (has(env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) !== has(env.TURNSTILE_SECRET_KEY)) add(has(env.TURNSTILE_SECRET_KEY) ? "NEXT_PUBLIC_TURNSTILE_SITE_KEY" : "TURNSTILE_SECRET_KEY", "must", "The sign-up bot check is half set up and would block sign-ups. Set both keys or neither.");
  else if (production && !has(env.TURNSTILE_SECRET_KEY)) add("TURNSTILE_SECRET_KEY", "should", "The sign-up bot check is off.");

  if (!has(env.NEXT_PUBLIC_SUPPORT_EMAIL)) add("NEXT_PUBLIC_SUPPORT_EMAIL", "should", "The public support email (shown on the privacy, terms and contact pages) is not set.");

  return out;
}
