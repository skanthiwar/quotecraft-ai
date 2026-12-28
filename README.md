# QuoteCraft AI

AI-assisted proposals and GST-ready quotations and invoices for Indian freelancers and small agencies.
Built with Next.js (App Router), TypeScript, Tailwind CSS and Neon Postgres. Deployed on Vercel.

**Live:** https://quotecraft-ai-ten.vercel.app

> Status: working product in beta. Payments for QuoteCraft's own plans are built but switched off until
> Razorpay keys are added, and sending documents by email waits for a verified sender domain.
> See [What is built](#what-is-built) and [What is not built yet](#what-is-not-built-yet).

## What is built

**Documents**
- **Proposals:** structured sections, with optional AI drafting from a short brief.
- **Sharing and emailing a proposal:** once a proposal is marked Sent, the same share panel gives your client a private read-only page with its written sections and a PDF download, and can email it with the PDF attached. Your client sees the last version you saved. There are no prices in a proposal: those belong in the quotation.
- **Quotations:** line items, discount, GST (CGST + SGST or IGST), a GST rate and HSN/SAC code per line, branded PDF.
- **Tax invoices:** created from a quotation or from scratch, their own number series, statuses, PDF with the amount in words.
- **Payments:** record money received with numbered receipts (PDF), part payments, balance due.
- **Credit notes:** issued against an invoice, can never exceed it; balance and status follow automatically.
- **Repeating invoices:** a daily job makes draft copies on a schedule (weekly to yearly). Nothing is ever sent automatically.
- **Templates and clients:** reusable templates, a client list with GSTIN and address.

**Reports and sharing**
- **GST sales register:** issued invoices and credit notes for a period with taxable value, CGST, SGST and IGST, by rate and by month, plus a CSV download for your accountant (Invoices → GST sales register).
- **Client statements:** what a client was billed, credited and paid, with a running balance, unpaid invoices and ageing, as a PDF (client page → Statement).
- **Sharing a statement:** on the statement page, create a private link for the period and currency on screen. Your client sees a read-only statement and can download the PDF. The figures stay live (a payment you record later shows up on the same link), and the open count is real. You can also email it from the same panel: the link and the PDF go out from your business name, with replies to your address.
- **Client acceptance:** on the shared page of a Sent quotation, your client can Accept or Decline by typing their full name, ticking a confirmation box and pressing the button. It works once, only while the quotation is Sent and not past its valid-until date; the status changes and you are emailed (when email is set up). The quotation page shows who answered, when, and the total at that time, and warns if you edited it afterwards. To let them answer again, set the status back to Sent. This records your client’s confirmation; it is not a guaranteed legal e-signature.
- **Accepted copy of the PDF:** once a client accepts a quotation online, its PDF (the client’s download, the emailed copy and your own) carries an “Accepted online by <name> on <date>” block with the total they accepted. A quotation that is not accepted prints exactly as before. If you edit it after acceptance, the block says so.
- **Pay by UPI on invoices:** save your UPI ID in Settings → Business profile. Your client then sees a QR code and a “Pay with a UPI app” button on an unpaid INR invoice, filled with the balance due. It is not a payment gateway: the money goes straight to your UPI, QuoteCraft cannot see it, and you record the payment yourself as before.
- **“I have paid” notice:** on the shared invoice your client can press “I have paid”, type their name, the amount, the date and an optional UPI/bank reference, and tick a confirmation. It only sends you a note (an email and a panel on the invoice): nothing is marked paid until you check your own account and press Record, or dismiss it. While a notice is waiting, reminders for that invoice pause for up to 7 days. See [docs/decision-log.md](docs/decision-log.md#client-i-have-paid-notice).
- **Email a payment receipt:** on an invoice, each recorded payment has an Email receipt button. It emails your client the receipt PDF with the amount received, the date, and what is still owed (or “paid in full”). It is never sent automatically, can be sent again, and counts toward the same email limits. Needs a verified sender domain to reach clients.
- **Remind several clients at once:** on the Unpaid invoices page, choose up to 10 invoices, review exactly who will be emailed, then send. By default each invoice gets its own polite reminder at that client’s saved email; tick “Combine” to send each client ONE email listing all their chosen invoices (same currency) with the total. All the usual rules apply (only Sent invoices with a balance, never repeated within 3 days, shared email limits). The batch stops, and says so, if you reach the hourly or daily limit. Needs a verified sender domain to reach clients.
- **Share links:** a private link to an issued quotation, invoice or credit note. The client sees a read-only page and can download the PDF, with no account. The panel shows real "opened" counts. See [docs/decision-log.md](docs/decision-log.md#share-links-quotations-invoices-credit-notes).
- **Email to a client:** from the same panel, email the link and the PDF from your business name, with replies going to your business address. Limited to 10 an hour and 25 a day. It only reaches clients once a sender domain is verified in Resend. See [docs/decision-log.md](docs/decision-log.md#emailing-documents-to-clients).
- **Payment reminders:** on an invoice that is Sent and still has a balance, send one polite reminder by email (amount owed, due date, the invoice link). It is never sent automatically; one per invoice every 3 days; it counts toward the same email limits. See [docs/decision-log.md](docs/decision-log.md#payment-reminders).
- **Unpaid invoices:** one page listing every Sent invoice that still has a balance, most overdue first, with the days overdue, the balance after payments and credit notes, and when the last reminder went. Totals are kept per currency. Reached from the Invoices page.
- **Automatic payment reminders:** off unless you switch it on per invoice. A daily job (see `vercel.json`) emails your client a polite reminder 1 day after the due date, then every 7 days, up to 3 in all, and stops by itself when the invoice is paid, cancelled or you turn it off. The wording gets a little firmer each time (friendly, then “Second reminder”, then “Final reminder”) and never threatens or mentions fees or legal action. The invoice page shows which reminder is next and when the last one went. Needs `CRON_SECRET` and a verified sender domain. See [docs/decision-log.md](docs/decision-log.md#scheduled-payment-reminders).
- **Your own reminder plan, and one switch per client:** on an invoice you can choose the days before the first reminder (0 to 30), the gap between reminders (3 to 30) and how many in all (1 to 6). On a client’s page you can turn on automatic reminders for all of that client’s unpaid invoices at once: each gets its own schedule from the daily job, new ones are picked up each morning, nothing is sent the day you switch it on, an invoice you turned off by hand stays off, and turning the client off stops the reminders it started. See [docs/decision-log.md](docs/decision-log.md#automatic-reminders-for-a-whole-client-and-a-custom-plan).
- **Scheduled invoice sending:** on a draft or Sent invoice, choose one date (tomorrow to 90 days ahead) and an address, and the invoice is emailed at about 9 am India time that day by the same daily job. It is rechecked at send time (skipped if paid, cancelled or already emailed to that address), a draft is marked Sent only when it goes, it counts toward the normal email limits, and you can cancel until it runs. Needs `CRON_SECRET` and a verified sender domain. See [docs/decision-log.md](docs/decision-log.md#scheduled-invoice-sending).
- **Daily summary email (owner only):** switch it on in Settings and every morning at about 9 am India time you get a short email at your own sign-in address: overdue and unpaid invoices, what became overdue yesterday, what is due in the next 3 days, payments you recorded, quotations clients answered, and any email or scheduled send that did not go out. It never goes to a client, and nothing is sent on a day with nothing to report. Needs `CRON_SECRET`; to reach any address other than the Resend account owner it needs a verified sender domain. See [docs/decision-log.md](docs/decision-log.md#owner-morning-digest).
- **Privacy policy, terms and contact pages:** `/privacy`, `/terms` and `/contact`, linked from the footer and the sign-up form, plus a short “Your data” section on the home page. The support address comes from `NEXT_PUBLIC_SUPPORT_EMAIL`. They are plain-language drafts and need a lawyer’s review before real customers rely on them. See [docs/decision-log.md](docs/decision-log.md#privacy-policy-terms-and-contact-pages).

**Account and platform**
- Sign-up with email verification, sign-in, password reset, one personal workspace per user, a full data export and account deletion.
- Plans and billing: Free and Pro, with limits enforced on the server, and Razorpay subscriptions confirmed by signed webhooks. Until all four Razorpay variables are set, everyone is on an unlimited "beta" plan.
- Search, dashboard, recent-activity log, rate limits, a strict Content-Security-Policy, a health check and structured logs ([docs/monitoring.md](docs/monitoring.md)).

## What is not built yet

- Taking payments online for your invoices (a payment gateway). Pay by UPI is a shortcut only: you record the payment yourself.
- Emailing to real clients needs a verified sender domain in Resend; until then every email only reaches your own address.
- E-invoicing (IRN / QR). It needs an approved API provider.
- Error tracking (Sentry), an uptime monitor and CAPTCHA keys. They need accounts the app cannot create.
- Invoice numbers follow the calendar year, not the Indian financial year.

## The rules this project never breaks

- **All money is calculated on the server** in integer minor units (paise), with half-up rounding. The browser may preview, but its totals are never trusted or stored. **AI never sets a price, a tax or a total.**
- **No fake analytics.** There is no "Viewed" document status. The only view information is the share-link open count, which is real and labelled as such.
- **Every database query is scoped to the signed-in workspace.** A document, client or link id alone is never enough.
- **Plan and usage limits are enforced on the backend.**
- **No secrets in Git.** Never paste keys into chat, issues or logs.

## Requirements

- Node.js 20.9 or newer (developed on Node 26)
- pnpm 12 (`npm install -g pnpm`)
- Git

## Getting started

```bash
pnpm install
cp .env.example .env.local   # Windows PowerShell: Copy-Item .env.example .env.local
pnpm dev
```

Open http://localhost:3000. If that port is busy, use `pnpm dev -p 3100`.

## Database and login

1. Create a Neon project. In the dashboard open **Connect** and copy two strings:
   the **pooled** one into `DATABASE_URL` and the **direct** one into `DATABASE_URL_UNPOOLED`.
2. Put a random 32+ character string in `AUTH_SECRET` (see `.env.example`).
3. Create the tables: `pnpm db:migrate`
4. `pnpm dev`, then open `/sign-up`. Without a Resend key, the verification link is
   printed in the terminal running `pnpm dev`.

**Changing the schema:** edit `src/db/schema/*`, run `pnpm db:generate` (creates a SQL file in
`drizzle/`, commit it), then `pnpm db:migrate`.

> **Local and production currently share ONE database.** Anything you save locally is real data on the live site,
> so do not create test invoices or fake users there. Tests do not need it: `pnpm test` runs the real migrations
> against an in-memory Postgres.
>
> **Migrate before you deploy.** Code that reads a new table breaks the pages that use it until the table exists.
> Run `pnpm db:migrate` first, confirm it printed "migrations applied successfully!", then merge and push.
> Migrations are additive (new tables and columns), so an older deployment keeps working during the gap.

## Scripts

| Command | What it does |
|---|---|
| `pnpm dev` | Start the development server |
| `pnpm build` | Production build (must pass before every push) |
| `pnpm start` | Run the production build locally |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | TypeScript check without building |
| `pnpm test` | Unit and database tests (Vitest, about 500 tests) |
| `pnpm db:generate` | Create a migration file from schema changes |
| `pnpm db:migrate` | Apply migrations to the database in `.env.local` |
| `pnpm db:studio` | Browse the database in your browser |
| `pnpm email:preview` | Render the sign-up and reset emails to look at them |

If `pnpm test` fails with "could not allocate memory" on a small machine, run fewer tests at once:
`pnpm exec vitest run --maxWorkers=4`.

## Project layout

```
src/app/                 Routes. (app)/ is the signed-in area, (auth)/ sign-in and sign-up,
                         (public)/ pages anyone with a link can open (shared documents).
src/app/api/             API routes (documents, payments, billing, reports, share, cron, ...)
src/components/          UI: ui/ primitives, app/ shell, plus one folder per feature
src/db/schema/           Database tables (Drizzle). Migrations are in drizzle/
src/lib/money/           The money engine: the ONLY place totals and tax are computed
src/lib/documents/       Saving documents, numbering, statuses, credit-note rules
src/lib/payments/        Payments, receipts, invoice balance and status
src/lib/reports/         GST sales register
src/lib/statements/      Client statements
src/lib/share/           Share links, the public document, client acceptance
src/lib/email/           Emailing documents, reminders (single, batch, combined, automatic), scheduled sending
src/lib/billing/         Plans, limits, Razorpay
src/lib/pdf/             PDF layouts (@react-pdf/renderer)
design/mockups/          Static HTML design mockups (reference only)
docs/                    Decision log, monitoring guide, research notes
```

Design tokens live in `src/app/globals.css`. Change colours and fonts there, not in individual components.
The pages are built to work from 320px wide phones up to large desktops.

## Environment variables

Every variable is documented in [.env.example](.env.example). Real values go in `.env.local`
(never committed). On Vercel, set them in Project Settings → Environment Variables, then redeploy.

| Group | Variables | Notes |
|---|---|---|
| Required | `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `AUTH_SECRET`, `NEXT_PUBLIC_APP_URL` | `BLOB_READ_WRITE_TOKEN` appears in `.env.example` but nothing uses it yet (logos are stored in the database). |
| Email | `RESEND_API_KEY`, `EMAIL_FROM` | A `resend.dev` sender can only deliver to your own Resend account address. Verify a domain to email anyone else. |
| AI drafting | `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL` | Leave empty to switch AI off. Works with any OpenAI-compatible API (Gemini free tier is used today). |
| Billing | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_PLAN_ID_PRO`, `RAZORPAY_WEBHOOK_SECRET` | Billing switches on only when **all four** are set. The webhook secret must be identical in Vercel and in Razorpay. |
| Free trial | `TRIAL_DAYS`, `TRIAL_LAUNCH_DATE` (both optional) | Only matters once billing is on. `TRIAL_DAYS` is 1 to 60 (default 14, a placeholder). `TRIAL_LAUNCH_DATE` (YYYY-MM-DD) makes the trial count from that day for accounts created before it. |
| Online payments | `GATEWAY_ENCRYPTION_KEY` (32+ random characters) | Switches on "Pay now" for owners who connect their own Razorpay in Settings. Encrypts their keys at rest. Keep it secret and never change it afterwards, or saved keys stop working. |
| Public contact | `NEXT_PUBLIC_SUPPORT_EMAIL` | The support email shown on the privacy, terms and contact pages. It is public. Needs a redeploy to change. Leave empty and the pages say it is being set up. |
| Scheduled jobs | `CRON_SECRET` | 16+ characters. Protects the two daily jobs (repeating invoices, automatic payment reminders and scheduled invoice sends and the owner’s daily summary). Use a different value locally. |
| Optional | `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Sign-up CAPTCHA (Cloudflare Turnstile). Set both, then redeploy. Leave empty to switch it off. |

## Deployment

1. Push to GitHub.
2. Import the repository in Vercel. The Next.js preset needs no configuration.
3. Every branch gets a preview deployment; `main` deploys to production.
4. `vercel.json` schedules the daily repeating-invoice job (06:00 India time).

Pushing to `main` redeploys production. Before you push: lint, typecheck, tests and `pnpm build` must all pass,
and any new migration must already be applied (see [Database and login](#database-and-login)).

**Billing go-live checklist** (Razorpay Subscriptions): create a Razorpay account and try everything in Test Mode first,
generate test keys, create a monthly ₹499 plan, add the webhook `https://<your-domain>/api/billing/webhook` with the subscription
events ticked, put all four variables in `.env.local` and Vercel, redeploy, then test a payment with Razorpay's test card.
Switch to live keys only after that works.

## Before real customers

- Verify a sender domain in Resend, and set `EMAIL_FROM` on Vercel to an address on it. Until then, emailing a client fails with a clear message and sign-up emails reach only your own address.
- Move AI from the free tier to a paid plan.
- Use a separate production database, so local work cannot touch live data.
- Vercel's Hobby plan is for non-commercial use: move to Pro when you take payments.
- Set `NEXT_PUBLIC_SUPPORT_EMAIL` and have a lawyer read the privacy policy and terms.
- Have an accountant check the GST slabs, the invoice and credit-note layouts and the register.
- Switch on an uptime monitor on `/api/health` ([docs/monitoring.md](docs/monitoring.md)).

## Working on this code

- This project uses a recent Next.js (16) with changes from older versions. Read the relevant guide in
  `node_modules/next/dist/docs/` before relying on an API from memory (see [AGENTS.md](AGENTS.md)).
- Work on a branch, run the checks, and merge to `main` only when you mean to deploy.
- Decisions and the reasons behind them are recorded in [docs/decision-log.md](docs/decision-log.md). Add to it when you decide something non-obvious.
