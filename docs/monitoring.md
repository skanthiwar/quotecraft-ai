# Monitoring and alerts

What the app does by itself, and the few things only you can switch on (they need accounts the app cannot create for you).

## Built into the app

- **Health check:** `GET /api/health` returns `200 {"status":"ok"}` when the app can reach its database and `503` when it cannot. It reveals nothing else, so it is safe to leave public.
- **Structured logs:** important events are written as one JSON line each (see `src/lib/log.ts`) and appear in **Vercel → your project → Logs**. Search for these:
  - `"level":"error"`: anything that failed on the server. `request.failed` comes from Next.js itself (page or route crashed) and carries the route and an error digest. `health.db_down`, `audit.write_failed`, `rate_limit.failed_open` are specific problems.
  - `"event":"auth.locked"` / `"auth.sign_in_failed"`: someone is guessing passwords.
  - `"event":"rate_limit.blocked"`: someone is hitting a limit (a heavy user, or a script).
  Logs never contain passwords, tokens, email addresses, query strings, or document contents.
- **Activity log for owners:** Settings → Recent activity shows each account its own sign-ins, failed attempts, password changes and document/client/template changes.

- **Daily housekeeping and settings check:** the daily job (`/api/cron/reminders`) deletes expired counters, sessions and reset links, and logs `"event":"config.problems"` (names of missing or half-set settings, never values) whenever something is off. After each deploy, search the logs for it once. Failures in any daily step log `*.run_failed`.

## You need to switch on (about 10 minutes, free tiers are enough)

1. **Uptime alert (most important).** Create a free monitor at UptimeRobot, Better Stack or similar:
   - URL: `https://<your-vercel-domain>/api/health`
   - Check every 5 minutes; alert by email (and phone push if offered) when it is not `200`.
   This tells you within minutes if the site or database is down, before a customer does.
2. **Vercel alerts.** In Vercel → Project → Settings → Notifications, turn on failed-deployment emails. On a paid plan, Observability → Alerts can alert on error rate.
3. **Error tracking (optional, recommended once you have users).** Sentry's free plan gives grouped errors with stack traces and email alerts. It needs a Sentry account and a DSN; ask to have it added when you are ready. The `onRequestError` hook in `src/instrumentation.ts` is the place it would plug in.
4. **Neon.** In the Neon console, check Project → Settings → Notifications and keep an eye on storage and compute usage. Neon backups: confirm the retention window for your plan.

## Bot protection (Cloudflare Turnstile)

Sign-up and "forgot password" ask the browser to pass a free Cloudflare check. It is switched off until you set both keys:

1. In the Cloudflare dashboard, open **Turnstile** and add a widget for your production domain (and `localhost` if you want it locally).
2. Copy the **site key** into `NEXT_PUBLIC_TURNSTILE_SITE_KEY` and the **secret key** into `TURNSTILE_SECRET_KEY` on Vercel (and `.env.local`).
3. **Redeploy.** The site key is baked into the page at build time, so changing it needs a new build.
4. Check: open the sign-up page; you should see the check finish by itself, and the button enable.

If only one key is set the check will block sign-ups, so always set both. To turn it off, remove both and redeploy.

## Account protection summary

| Protection | Where | Limit |
|---|---|---|
| Sign-in/sign-up speed limit | per IP address, Better Auth | 3 attempts per 10 seconds |
| Reset/confirmation email limit | per IP address | 3 per minute |
| Sign-in pause | per email address | 5 wrong passwords in 10 minutes pauses sign-in for the rest of that window; resetting the password by email lifts it |
| Sign-up / reset bot check | Cloudflare Turnstile | when keys are set |
| App actions | per signed-in user | PDFs 20/min, saves 60/min, uploads 10/min |
