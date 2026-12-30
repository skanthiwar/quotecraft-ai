# QuoteCraft AI

AI-assisted proposals and GST-ready quotations and invoices for Indian freelancers and small agencies.
Built with Next.js (App Router), TypeScript, Tailwind CSS and Neon Postgres. Deployed on Vercel.

**Live:** https://quotecraft-ai-ten.vercel.app

> Status: working product in beta. Every planned feature is built. Payments for QuoteCraft's own plans are
> switched off until Razorpay keys are added, and email reaches only the owner's own address until a sender
> domain is verified (the domain is bought at launch).
> See [What is built](#what-is-built) and [What is not built yet](#what-is-not-built-yet).

## What is built

**Documents**
- **Proposals:** structured sections, with optional AI drafting from a short brief.
- **Sharing and emailing a proposal:** once a proposal is marked Sent, the same share panel gives your client a private read-only page with its written sections and a PDF download, and can email it with the PDF attached. Your client sees the last version you saved. There are no prices in a proposal: those belong in the quotation.
- **Quotations:** line items, discount, GST (CGST + SGST or IGST), a GST rate, HSN/SAC code and optional unit (NOS, KGS and the other GST unit codes) per line, branded PDF.
- **Tax invoices:** created from a quotation or from scratch, their own number series, statuses, PDF with the amount in words.
- **Numbers:** new accounts number by the Indian financial year (`INV-2026-27-0007`, 16 characters, the GST maximum); older accounts can stay on calendar years (Settings → Document numbers). Invoices and credit notes get their number only when they are issued (marked Sent), so a thrown-away draft never leaves a gap in the series; numbered ones are cancelled, not deleted. Quotations are numbered when first saved.
- **Currencies:** pick INR, USD, EUR, GBP, AED, AUD, CAD or SGD on a quotation, invoice or credit note, with a default per client. Nothing is converted: prices are typed in the document's currency. You may enter the rate you used, and the server prints the rupee value at that rate. Pay now, UPI, GST register and GSTR-1 stay rupee-only.
- **Payments:** record money received with numbered receipts (PDF), part payments, balance due.
- **Credit notes:** issued against an invoice, can never exceed it; balance and status follow automatically.
- **Repeating invoices:** a daily job makes draft copies on a schedule (weekly to yearly). Nothing is ever sent automatically.
- **Templates and clients:** reusable templates, a client list with GSTIN, address and usual currency.
- **Client portal:** one private link per client that lists their current quotations, invoices and credit notes and the balance they owe. Every document opens through its own share page, so accepting, "I have paid" and Pay now work as before. No client accounts. See [docs/decision-log.md](docs/decision-log.md#client-portal-migration-0031).

**Reports and sharing**
- **GSTR-1 preparation:** Reports → GSTR-1 turns a month or quarter of issued invoices and credit notes into the tables 4A, 5, 7, 9B, 12 and 13 with a list of problems to fix (missing place of supply, goods without a unit, gaps in the number series) and a CSV per table. It is working data for your accountant, not a filed return, and it has never been tried against the GST portal.
- **Expenses and money in and out:** record expenses (amount, the GST typed from the bill, category, vendor, optional client) with filters and a CSV. Keep the **bill** (a JPG, PNG or PDF up to 1 MB, 100 MB per workspace) with each expense. Note a bill that was in another currency ("Billed as USD 24.00": a reference only, the rupee amount is what counts). Set up **repeating expenses** (rent, subscriptions): when one is due the Expenses page lists it and you press Add (changing the amount if the bill differed) or Skip; nothing counts until you add it. Reports → Money in and out shows received less spent, on a cash basis, with billed beside it and the GST position labelled for your accountant. Rupees only.
- **E-invoicing (IRN), by hand, off by default:** only for businesses above roughly ₹5 crore turnover. Switch it on in Settings; an issued B2B invoice or credit note then gets a checklist, a file to upload on the government portal, and a place to paste back the IRN, acknowledgement and signed QR. The IRN is checked against its own hash, the invoice is locked once one is recorded, and the IRN and QR print on the PDF. The app never calls the portal. The ₹5 crore threshold and file format are from secondary sources: an accountant must confirm them. See [docs/decision-log.md](docs/decision-log.md#e-invoicing-irn-by-hand-route-migration-0035-additive).
- **GST sales register:** issued invoices and credit notes for a period with taxable value, CGST, SGST and IGST, by rate and by month, plus a CSV download for your accountant (Invoices → GST sales register).
- **Client statements:** what a client was billed, credited and paid, with a running balance, unpaid invoices and ageing, as a PDF (client page → Statement).
- **Sharing a statement:** on the statement page, create a private link for the period and currency on screen. Your client sees a read-only statement and can download the PDF. The figures stay live (a payment you record later shows up on the same link), and the open count is real. You can also email it from the same panel: the link and the PDF go out from your business name, with replies to your address.
- **Client acceptance:** on the shared page of a Sent quotation, your client can Accept or Decline by typing their full name, ticking a confirmation box and pressing the button. It works once, only while the quotation is Sent and not past its valid-until date; the status changes and you are emailed (when email is set up). The quotation page shows who answered, when, and the total at that time, and warns if you edited it afterwards. To let them answer again, set the status back to Sent. This records your client’s confirmation; it is not a guaranteed legal e-signature.
- **Accepted copy of the PDF:** once a client accepts a quotation online, its PDF (the client’s download, the emailed copy and your own) carries an “Accepted online by <name> on <date>” block with the total they accepted. A quotation that is not accepted prints exactly as before. If you edit it after acceptance, the block says so.
- **Your own colour on client documents:** in Settings → Business details, pick a colour (six presets or your own hex). It is used on your PDFs, shared pages and the emails sent to your clients. Colours too light to read are refused. QuoteCraft's own screens and emails never change, and with no colour chosen everything looks as before.
- **Logo and state:** the logo (PNG, JPG or WebP; the browser shrinks it to fit, the server still only stores PNG/JPEG up to 256 KB) prints on every PDF, shows at the top of shared pages, the statement page and the client portal, and sits at the top of the white card in document and reminder emails (served by link-scoped routes `/api/share/[token]/logo`, `/api/share/statement/[token]/logo`, `/api/portal/[token]/logo`). State is a list of the GST states (a valid GSTIN fills it in and a mismatch is flagged) on the business profile and clients. The Settings form warns before you leave with unsaved changes.
- **Document defaults and signature (Settings):** invoice due days (0 = no due date), currency, tax type and GST rate pre-fill a NEW quotation or invoice (the form can still change them; totals are still computed by the server; copies, templates and saved documents are untouched). An optional signature or stamp image prints above "Authorised signatory" on invoice and credit-note PDFs only (never on quotations, proposals or shared pages). Settings has a "Jump to" link row. Migration 0039 adds only nullable columns.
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
- Sign-up with email verification, sign-in, password reset, a personal workspace for every user, a full data export and account deletion.
- **Team and roles:** invite people by email (up to 5 per workspace) as admin, member or read-only accountant; the owner keeps billing, online payments, the daily summary and the data export. Every API route checks the role on the server, and a person with several workspaces switches between them in the top bar. The invitation email only reaches real inboxes once a sender domain is verified; until then the owner gets the link to pass on. The owner can hand the workspace to another member: an offer they must accept (7 days), the old owner becomes admin, saved online-payment keys and the daily summary are switched off, and it is blocked while a paid subscription runs.
- **Long lists and long pages:** document lists show the first 20 with a "Show 20 more" button (the list pages load the newest 100, and say so); a round Back to top button appears after you scroll about a screen (on phones it sits above the bottom bar, and it respects reduced motion). The activity log shows real dates ("Today, 30 Dec", "Thu, 24 Dec") and says times are India time.
- **Search that also jumps to pages:** typing a page name or a word for it ("home", "bill", "gst", "new invoice") offers that page as a "Go to" suggestion under the search box and at the top of the results. It only ever offers a link, never redirects by itself, and each role is offered only the pages it may open. The list is in `src/lib/page-search.ts`.
- **Installable app (PWA):** add it to a phone's home screen. It still needs a connection: nothing private is cached.
- **Owner handover:** the owner can offer the workspace to a teammate (an email with a link, valid for 7 days); on acceptance ownership moves and the old owner becomes an admin. Every step is checked on the server and the offer can be withdrawn. Table: `ownership_transfers` (migration 0037).
- **Free trial:** once billing is on, every new workspace gets a 30-day trial counted from sign-up, with a banner and an ending-soon email. After it the account stays, with all its data, on the Free plan (10 documents a month, 5 AI drafts, 1 schedule) and is asked to subscribe; export stays open. The pop-up and the ending-soon email list exactly what changes on Free and what stays theirs (built from the plan table in `src/lib/billing/plans.ts`), and on Free a line at the top of the app shows the month's usage (for example 7 of 10 new documents) with an upgrade link. Addresses in `FULL_ACCESS_EMAILS` (the product owner's own workspace) never have a trial or limits.
- Plans and billing: Free and Pro, with limits enforced on the server, and Razorpay subscriptions confirmed by signed webhooks. Until all four Razorpay variables are set, everyone is on an unlimited "beta" plan.
- Search, dashboard, a recent-activity log (short list with filters, day groups and folded repeats), rate limits, a strict Content-Security-Policy, a health check and structured logs ([docs/monitoring.md](docs/monitoring.md)).

## What is not built yet

- Taking payments online for your invoices (a payment gateway). Pay by UPI is a shortcut only: you record the payment yourself.
- Emailing to real clients needs a verified sender domain in Resend; until then every email only reaches your own address.
- E-invoicing through the government API. The by-hand route is built; sending straight to the portal needs an approved provider (GSP).
- Team: per-seat pricing. Expenses: foreign-currency totals, reading bills with AI. GSTR-1: the portal JSON file, exports, SEZ and reverse charge.
- A real browser, phone and portal run of the newest features: they are tested in code, not clicked through on a device.
- Error tracking (Sentry), an uptime monitor and CAPTCHA keys. They need accounts the app cannot create.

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
| `pnpm test` | Unit and database tests (Vitest, about 950 tests) |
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
src/lib/reports/         GST sales register, GSTR-1, money in and out
src/lib/expenses/        Expenses
src/lib/einvoice/        IRN: file builder, hash check, recording, lock
src/lib/team/            Invitations, members, roles
src/lib/auth/            Sessions and the permission table (permissions.ts)
src/lib/portal/          Client portal
src/lib/statements/      Client statements
src/lib/share/           Share links, the public document, client acceptance
src/lib/email/           Emailing documents, reminders (single, batch, combined, automatic), scheduled sending
src/lib/billing/         Plans, limits, Razorpay
src/lib/pdf/             PDF layouts (@react-pdf/renderer)
src/lib/brand/           The per-business accent colour: presets, contrast rule, CSS variables
design/mockups/          Static HTML design mockups (reference only)
docs/                    Decision log, monitoring guide, research notes
```

Design tokens live in `src/app/globals.css`. Change colours and fonts there, not in individual components.
The look is editorial: warm charcoal (`#1D2124`) and copper (`#B4693A`) on warm paper (`#F5F1EA`), serif headings (Newsreader), Inter for text, flat surfaces, links in dark copper (`#8F5129`). The same palette is used in the emails (`src/lib/email/templates.ts`), the PDFs (`src/lib/pdf/`), the app manifest and the icons (`src/app/icon.svg`, `favicon.ico`, `/pwa-icons/`). A business can recolour only what its own clients see (see "Your own colour" above); QuoteCraft's own screens and emails never change. Token names such as `indigo` are historical: they now hold the charcoal. Looks are kept as git tags (`design-v1-indigo`, `design-v2-emerald`, `design-v3-editorial` is the current one).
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
| Free trial | `TRIAL_DAYS`, `TRIAL_LAUNCH_DATE`, `FULL_ACCESS_EMAILS` (all optional) | Only matters once billing is on. `TRIAL_DAYS` is 1 to 60 (default 30). `TRIAL_LAUNCH_DATE` (YYYY-MM-DD) makes the trial count from that day for accounts created before it. `FULL_ACCESS_EMAILS` (comma-separated sign-in addresses) gives that person's own workspace the full allowance with no trial and no expiry; empty means nobody is exempt. |
| Online payments | `GATEWAY_ENCRYPTION_KEY` (32+ random characters) | Switches on "Pay now" for owners who connect their own Razorpay in Settings. Encrypts their keys at rest. Keep it secret and never change it afterwards, or saved keys stop working. |
| Public contact | `NEXT_PUBLIC_SUPPORT_EMAIL` | The support email shown on the privacy, terms and contact pages. It is public. Needs a redeploy to change. Leave empty and the pages say it is being set up. |
| Scheduled jobs | `CRON_SECRET` | 16+ characters. Protects the two daily jobs (repeating invoices; automatic payment reminders, scheduled invoice sends and the owner’s daily summary). Use a different value locally. |
| AI (alternative names) | `OPENAI_API_KEY`, `OPENAI_MODEL` | Older names: they still work and mean OpenAI itself. Prefer the `AI_*` variables. |
| Optional | `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Sign-up CAPTCHA (Cloudflare Turnstile). Set both, then redeploy. Leave empty to switch it off. |

## Deployment

1. Push to GitHub.
2. Import the repository in Vercel. The Next.js preset needs no configuration.
3. Every branch gets a preview deployment; `main` deploys to production.
4. `vercel.json` schedules two daily jobs: repeating invoices (06:00 India time) and reminders (09:00), which also runs scheduled sends and the owner's daily summary.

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
- Have an accountant check the GST slabs, the invoice and credit-note layouts, the register, the GSTR-1 tables, the expenses GST line and the e-invoicing thresholds and file format.
- Switch on an uptime monitor on `/api/health` ([docs/monitoring.md](docs/monitoring.md)).

## Working on this code

- This project uses a recent Next.js (16) with changes from older versions. Read the relevant guide in
  `node_modules/next/dist/docs/` before relying on an API from memory (see [AGENTS.md](AGENTS.md)).
- Work on a branch, run the checks, and merge to `main` only when you mean to deploy.
- Decisions and the reasons behind them are recorded in [docs/decision-log.md](docs/decision-log.md). Add to it when you decide something non-obvious.
- Bigger features start as a design note in `docs/design-*.md`, approved before any code. `docs/signed-in-checklist.html` is a printable list for testing the signed-in screens by hand.
- Every API route must name its permission with `denyUnless(session, "...")`; a test fails if one does not.
