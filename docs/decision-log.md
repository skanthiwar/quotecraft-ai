# QuoteCraft AI: Decision Log

Status values: **Approved** (you confirmed), **Proposed** (my recommendation, not yet confirmed), **Verify** (needs a fact check first).

| # | Area | Decision | Status |
|---|------|----------|--------|
| D1 | Customer | Start with Indian web/app/design agencies (2-10 people) and established freelancers who send 4+ quotes a month | Approved |
| D2 | Positioning | India-first: INR, GST, brief-to-quote speed. AI is a feature, not the moat | Approved |
| D3 | Framework | Next.js (App Router) + TypeScript + Tailwind, deployed on Vercel | Approved |
| D4 | Database | PostgreSQL on Neon via Vercel Marketplace, Drizzle ORM | Approved (re-check Neon/Drizzle versions at M2) |
| D5 | Auth | Better Auth (v1.7) with Drizzle adapter, email+password, mandatory email verification, 10+ char passwords. Google login deferred | Approved |
| D14 | Tenancy | Every user gets a personal `workspace` at sign-up; all customer data will hang off `workspace_id`, never `user_id`. Teams can be added later without a data migration | Approved |
| D15 | DB driver | Neon WebSocket Pool (`drizzle-orm/neon-serverless`), not the HTTP driver, because we need real transactions. App uses the pooled URL; migrations use the direct (unpooled) URL | Approved |
| D16 | Route protection | `proxy.ts` only checks that a cookie exists. Real validation against the DB happens in the `(app)` layout and in every API route. The proxy never redirects away from /sign-in (an expired cookie would loop) | Approved |
| D17 | Email | Resend over plain HTTP. With no key in development, emails are printed to the server terminal; in production a missing key is an error | Approved |
| D6 | PDF | `@react-pdf/renderer` on the server (no headless browser) | Approved (re-check Vercel memory limits at M7) |
| D7 | Money | Integer minor units (paise), single tested server module, AI never touches numbers | Approved |
| D8 | Storage | Private object storage (Vercel Blob or Cloudflare R2), signed URLs | Approved |
| D9 | Billing | No payment integration until after private beta. Plans set manually for beta users | Approved |
| D10 | Payments | Razorpay first for India; international via Merchant of Record later. Stripe India availability unverified | Verify |
| D11 | Hosting plan | Vercel Hobby is non-commercial; move to Pro before charging anyone | Verify |
| D12 | Design | Indigo/midnight palette, Plus Jakarta Sans (headings) + Inter (UI, numbers), pending mockup approval at M1 | Proposed |
| D13 | Architecture | Modular monolith, no microservices, no background queue in MVP | Approved |

## Money engine rules (implemented in `src/lib/money`, D7)
- Amounts are `bigint` minor units (paise). Quantities are strings with up to 3 decimals. Tax and discount rates are integer basis points (1800 = 18%).
- Rounding is half-up. Line amounts are rounded individually; tax is computed once on the taxable amount.
- Order: lines → subtotal → discount (percent or fixed, capped at subtotal) → taxable → tax → total.
- CGST/SGST: the halves always sum exactly to the total tax (SGST takes any odd paisa).
- Not yet built (decide later): tax-inclusive pricing, per-line tax rates, a "round-off to nearest rupee" line, and a confirmed GST-rounding rule from an accountant.
- Safety cap: any figure above 10^13 minor units (₹100 billion) is rejected.

## Hardening (before real users)
- **Rate limits are counted in Postgres**, not in memory: Vercel runs many instances, so an in-memory counter would let a script through. One atomic upsert per request (`lib/rate-limit.ts`).
- **App limits, per signed-in user:** PDF creation 20/min, saving/editing/deleting 60/min, logo upload 10/min. Over the limit returns 429 with `Retry-After`. If the limiter itself errors we let the request through and log it: we prefer not to lock everyone out over a counter.
- **Sign-in limits, per IP:** Better Auth's built-in rules (3 sign-in/sign-up attempts per 10 s; 3 reset or verification emails per 60 s), switched to database storage. Production only; local development is not limited.
- **Request size:** JSON bodies over 1 MB are refused before parsing (the largest real document is about 400 KB).
- **Security headers on every response:** nosniff, no framing (`X-Frame-Options` and CSP `frame-ancestors`), referrer policy, permissions policy, HSTS, COOP, and a CSP limited to `frame-ancestors`, `base-uri`, `form-action`, `object-src`.
- **Content-Security-Policy (tested in a real browser):** `script-src 'self'` alone, even with Next's experimental SRI, leaves the app unable to start: Next.js writes about 25 inline scripts into every page and the browser blocks them, so React never runs. The only strict fix is a per-request nonce, which makes every page render on each request and is incompatible with `cacheComponents`, the foundation of this app's rendering. We chose not to give that up for a header. The shipped policy (`src/lib/csp.ts`) allows only our own origin for scripts (plus inline, which Next needs), no eval in production, no plugins, no framing, no other form targets, no other connections. Our own code has no `innerHTML`, `eval` or `dangerouslySetInnerHTML`, and React escapes everything it renders. Revisit if the app ever moves off `cacheComponents`.
- **Account lockout (per email):** 5 wrong passwords within 10 minutes pauses sign-in for the rest of that window. Counted by email whether or not an account exists, so it reveals nothing. Temporary on purpose (a permanent lock would let anyone lock out anyone). Resetting the password by email lifts it. This is on top of the per-IP limit.
- **Bot protection:** Cloudflare Turnstile on sign-up and "forgot password", through Better Auth's captcha plugin. Off until `NEXT_PUBLIC_TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` are both set. Not on sign-in (the lockout and IP limit cover it, and it keeps sign-in friction-free); not on the confirmation-email resend (that button sits on the sign-in page, and it is limited to 3 per minute per IP).
- **Activity log:** `audit_log` table, append-only, shown to each owner under Settings. Records sign-ins, wrong passwords, lockouts, password reset requests and resets, and creating/editing/deleting documents, clients, templates, profile and logo. IP is stored only on sign-in events. Summaries never hold secrets or document contents. A failed log write never fails the user's action. Rows are not pruned yet.
- **Monitoring:** `GET /api/health` for uptime monitors, one-line JSON logs for every important event, and Next's `onRequestError` hook writing a structured error line. Alerts themselves need accounts only the owner can create: see `docs/monitoring.md`.
- **Still not done:** account deletion and data export, a super-admin view of the logs (today only the owner sees their own), pruning old audit rows, and Sentry (needs an account and DSN).
- Dependency audit (`pnpm audit --prod`) reported no known vulnerabilities.

## AI drafting
- **The AI never touches money.** The quotation helper can only suggest line descriptions and quantities: its reply format has no field for a price, and any line that still states an amount is thrown away. Totals, GST and rates stay in the money engine.
- **Proposals:** the AI fills only sections that are still empty, and never headings about pricing, payment, fees, terms, legal, liability, ownership, confidentiality, GST or tax. Drafts that mention a price are discarded and the user is told. Anything the user has typed is never replaced (checked again at the moment the answer arrives). Filled sections carry an "AI draft: read and edit" label until edited.
- **Privacy:** only the project description and the headings of sections being drafted go to OpenAI. No names, emails, clients, prices or existing text. The brief is treated as data (the system prompt says to ignore instructions inside it). Prompts and replies are never logged.
- **Allowance:** 20 AI drafts per workspace per month, taken in one atomic statement on the server (`ai_usage`), so simultaneous requests cannot exceed it. A failed call gives the credit back. Plus 10 requests per minute per user. Token counts are recorded for cost tracking.
- **Provider is swappable** (`lib/ai/provider.ts`); the OpenAI call uses strict JSON-schema output, a 45 s timeout and a 20-line / 12-section cap. Model comes from `OPENAI_MODEL`; the default is a placeholder to check against OpenAI's current list.
- **Any OpenAI-compatible service works** via `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL` (Google Gemini's free tier is the first target). For non-OpenAI services the request drops the `strict` flag and uses `max_tokens` at 3x, because compatibility layers differ; our own validation of every reply is unchanged. Free tiers may have small daily limits and may use prompts for training: check the provider's terms before real customers use it.
- **Switched off by default:** without a key (`AI_API_KEY` or `OPENAI_API_KEY`) the panels say "Not switched on yet". Tests use a faked provider; **the live OpenAI call is unverified until a key is added.**

## Tax invoices
- **An invoice is a third document type** that reuses the quotation form, money engine, GST logic, PDF layout, save and status code. No new table or migration: `documents.type` and `status` are plain text columns. Saved content has a due date and an optional reference instead of an expiry.
- **Numbers:** `INV-<year>-0001`, its own series per workspace and year, taken atomically in the saving transaction like quotation numbers. Gaps are normal after deleting. Calendar-year series, not an Indian financial-year series: switch if an accountant asks for `2026-27`.
- **Create from a quotation** (`/invoices/new?from=<id>`): lines, HSN codes, per-line GST, discount, notes and client carry over; dates start fresh, due in 15 days (editable); the invoice's reference reads "Quotation QT-...". The server recomputes the total when saved, like any invoice.
- **Statuses fit the document:** invoices are Draft, Sent, Paid, Cancelled; quotations and proposals keep Draft, Sent, Accepted, Declined. The server refuses a status that does not fit ("paid" on a quotation). **Overdue is derived, never stored:** a Sent invoice past its due date. A draft is not overdue (it was never sent); a paid or cancelled one is settled.
- **Dashboard:** invoice figures (unpaid, overdue, paid) are separate; the existing quotation figures exclude invoices, so nothing is double counted.
- **PDF:** "Tax invoice" when the seller has a GSTIN and tax is charged, otherwise plain "Invoice" (an unregistered business cannot issue a tax invoice). Shows invoice date, due date, "Bill to", the client's GSTIN, place of supply (the client's state, from the first two digits of their GSTIN), HSN/SAC and per-rate tax lines.
- **Amount in words** (Indian lakh/crore system, "Rupees ... and Paise ... Only") is printed on rupee invoices, computed on the server from the total.
- **Payments and receipts** (`payments` table, migration 0010): money received against a saved invoice. The balance is always derived (total minus the sum of payments), never stored. Recording locks the invoice row, refuses more than the balance, and sets the invoice to Paid when the balance reaches zero; deleting a payment puts a Paid invoice back to Sent. Part-paid invoices show "Part paid" (Overdue still wins when late). Each payment gets a receipt number `RCT-<year>-0001` from the same counter table, never reused, and a downloadable receipt PDF. The dashboard's "unpaid" figure is the balance still owed. A payment cannot be dated in the future. QuoteCraft records what the user types: it does not collect money or read a bank.
- **Not done, on purpose:** e-invoicing / IRN (needs a government-approved API provider account and only applies above a turnover threshold) and sending by email (needs a verified Resend domain). Have an accountant check the layout against your obligations before relying on it.
- Invoices cannot be saved as templates.

## Credit notes
- **A fourth document type** (`credit_note`, numbers `CN-<year>-0001`), built on the invoice form. It always belongs to one invoice of the same workspace and currency (the real link is `invoiceId` in its content; "Invoice INV-..." is only printed text). The link cannot be changed after the first save. No migration.
- **Only an issued note counts.** "Sent" means issued; drafts and cancelled notes do not change what the client owes. The credit notes against one invoice (draft or issued, not cancelled) can never add up to more than the invoice total, checked in the saving transaction.
- **Balance = total - payments - issued credit notes**, everywhere (invoice page, PDF, list, dashboard "unpaid", payment cap).
- **Status follows the money** (`payments/settle.ts`, run inside the transaction that changed a payment or credit note, with the invoice row locked): covered and something was received: Paid; fully credited with nothing received: Cancelled; a Paid invoice no longer covered (a payment or note removed or cancelled): back to Sent. A Cancelled invoice is never reopened automatically, because that could also be a manual choice.
- **Editing an invoice down** below what was received/credited is allowed but flagged on the invoice page, as for payments.
- Credit notes cannot be saved as templates. Not done: GST return reporting of credit notes (ask an accountant how they must be reported).

## Repeating invoices
- **Drafts only, never sent.** A schedule (`recurring_invoices`, migration 0011) belongs to one saved invoice (one schedule per invoice, 20 per workspace). On each due date a daily job creates a DRAFT copy using the invoice's lines as saved at that moment (so editing the source changes future drafts), with the invoice date set to the run day and the due date N days later. The owner reviews and issues each draft; nothing is emailed.
- **Frequencies:** weekly, monthly, quarterly, yearly, always counted from the start date so a schedule begun on the 31st lands on the last day of shorter months and returns to the 31st. The earliest start is tomorrow (the job runs once a day, 06:00 India time).
- **Missed periods make ONE draft**, not a pile (paused account, outage); resuming a paused schedule jumps to the next future date instead of firing at once.
- **Safe to run twice or at once:** each schedule is locked (`FOR UPDATE SKIP LOCKED`) and the draft and the advanced date are saved in one transaction. A full account or an unreadable source records a plain-words reason on the schedule (shown on the invoice page); unreadable sources pause it.
- **The job endpoint** `/api/cron/recurring` refuses to run unless `CRON_SECRET` (16+ characters) is set, and compares the `Authorization: Bearer` header in constant time. It answers with counts only. Schedule is in `vercel.json`. **Vercel's Hobby plan allows one run per day**, which is all this needs.
- Deleting the source invoice deletes its schedule; drafts already made stay. A deleted client does not skip a cycle: the draft is made without the client link.

## Plans and billing (Razorpay)
- **Plans live in code** (`lib/billing/plans.ts`): Free (10 new documents a month, 5 AI drafts, 1 repeating invoice), Pro (no monthly document cap, 100 AI drafts, 20 repeating invoices, Rs 499 a month). **These numbers and the price are placeholders to confirm before charging.** The displayed price must match the plan created in the Razorpay dashboard.
- **"Beta" until billing is configured.** With any of the four `RAZORPAY_*` variables missing, everyone has the old generous limits and no payment buttons work, so nothing changes for users until you decide to charge.
- **Limits are enforced on the server**: new documents per calendar month (India time) in `createDocument`, AI drafts in `runAi`, repeating invoices in `createSchedule`. A full month answers HTTP 402 with an upgrade hint; repeat-invoice drafts that hit the limit record the reason and retry the next day. Deleting a document does not give the month's allowance back.
- **Razorpay Subscriptions, hosted payment page.** Upgrade creates a monthly subscription and sends the customer to Razorpay's own page (`short_url`), so card details never touch QuoteCraft and no payment script is added to our pages (CSP unchanged).
- **We never decide "paid" ourselves.** The `subscriptions` row is written only from (a) a webhook whose HMAC-SHA256 signature over the exact raw body matches `RAZORPAY_WEBHOOK_SECRET`, or (b) a status the server fetched from Razorpay's API ("Refresh status"). The workspace is found by the Razorpay subscription id WE stored at checkout, never from the message body. Each event id is processed once, and a late older event cannot undo a newer state.
- **Pro now** = active, or pending (a failed payment being retried), or cancelled/paused but already paid up to a future date. Halted, expired, completed, or never-paid = Free. Cancel stops renewal at the end of the paid period.
- **Not done:** GST invoices for our own subscription fees, proration or yearly plans, Razorpay refunds from inside the app, an admin view of subscribers (use the Razorpay dashboard). Check Razorpay's timestamps and the cancel-at-period-end response in test mode before going live: the docs do not state them explicitly.

## Open facts to verify
- Competitor prices on their own sites (current figures came from aggregators)
- Vercel function memory limits and Hobby commercial-use terms
- Stripe availability and fees for Indian businesses
- Best-maintained auth library at the time of M3
- Whether GST registration is needed before the first paid subscription (ask an accountant)

## Share links (quotations, invoices, credit notes)

- **What:** the owner makes a private link for an issued document. Anyone holding it can read that ONE document and download its PDF, with no account. Nothing else in the account is reachable from it.
- **Token:** 32 random bytes (43 URL-safe characters), stored as-is in `share_links.token`. It is not hashed: the document it opens sits in the same database, so a database leak would expose it anyway, and the owner needs to copy the link again later. One link per document; "make a new link" replaces the token (the old address dies at once) and resets the counts; "turn off" keeps the row.
- **Only issued documents:** not drafts, not cancelled ones. If a document later goes back to draft or is cancelled, its link stops working. Deleting the document deletes the link.
- **"Opened" is real, but it is not a document status:** the shown page makes one POST from the visitor's browser. Link-preview robots fetch HTML but run no scripts, so they are not counted; the owner's own signed-in visit is not counted; visits less than 30 minutes apart count once. It is shown in the share panel ("Opened 3 times, last ..."), never as a `viewed` status, because it proves a page was opened by someone holding the link, not that the client read or accepted it.
- **Public routes:** `/share/[token]` (page), `/api/share/[token]/pdf` (limited to 20 a minute per link, because it has no sign-in and rendering a PDF is costly), `/api/share/[token]/view` (always answers 204, so it reveals nothing). The page is `noindex` and sends no referrer.
- **Not built yet:** statements, the client accepting a quotation or proposal online. (Proposals are covered in "Proposal sharing and emailing" below. Email sending needs a verified Resend domain.)

## Emailing documents to clients

- **What:** from the Share panel the owner can email an issued quotation, invoice or credit note to one client: a short message, a summary (total, balance due, due or valid-until date), the private share link and the PDF attached. It is written from the business, not from QuoteCraft: the sender name is the business name, replies go to a reply-to address the owner confirms, and QuoteCraft appears only in a small footer line.
- **Sender:** the address is `EMAIL_FROM` (on our verified domain); only the display name changes. A `resend.dev` sender is Resend's test address and delivers only to the account owner, so the panel warns about it and the send fails with a plain reason, until a real domain is verified. Resend's own error text goes to our logs, never to the screen or the database.
- **Abuse limits (the endpoint can write to strangers):** one recipient per send, a 600-character note, 10 emails an hour per user, 25 a day per workspace (failed sends do not count against the day), only the signed-in owner's own issued documents. Addresses are validated and line breaks are rejected, names and subject are stripped of control characters, and everything typed is HTML-escaped.
- **The link in the email** is built from the address the owner is using in the browser (the request), not from `NEXT_PUBLIC_APP_URL`, which may be stale. Emailing makes a link if there is none, but never switches a link back on that the owner turned off.
- **"Emailed" is not "delivered":** `document_emails` records that the email service accepted the message (`sent`) or refused it (`failed`). We cannot see delivery or reading, and the page says so. The share link's open count is the only real signal that a client looked. It is part of the account export.
- **Not built:** emailing proposals or statements, scheduled reminders for overdue invoices, bounce handling.

## Payment reminders

- **Manual first.** The owner presses "Send reminder" on a Sent invoice that still has a balance. Nothing is sent automatically: a wrongly timed or wrongly addressed reminder to a client damages a relationship and the owner's name, so a person reviews each one. Scheduled reminders can come later, with a switch per invoice.
- **Only money actually owed.** The balance, due date and days late are read from what is saved (payments and issued credit notes included), never from the browser. Drafts, cancelled, Paid and fully settled invoices are refused on the server, and the panel only appears when there is something to chase.
- **Polite wording.** "Friendly reminder" before the due date, "Payment reminder" after. Every message says "if you have already paid, please ignore this".
- **Limits.** One successful reminder per invoice every 3 days (a failed send does not start the wait), the same 10 an hour per user and 25 a day per workspace as document emails. The cooldown is kept in the database, so it survives restarts.
- **Same machinery.** Reminders reuse the email sender, the private share link (never switched back on if the owner turned it off) and the `document_emails` log, with a new `kind` column ("document" or "reminder", migration 0015). No PDF is attached; the link opens the invoice.
- **Honest wording.** "Reminder sent" means the email service accepted it. It is not proof of delivery or that the client read it.

## Unpaid invoices list

- **One list, worked out on the server.** `/reports/overdue` lists every invoice marked Sent whose balance (total less recorded payments and issued credit notes) is above zero. Drafts, cancelled, Paid and fully credited invoices are not listed, so it never chases money that is not owed.
- **Overdue means after the due date.** Due today is not overdue. An invoice with no due date is listed as "No due date" and is never counted as overdue. Order: most overdue first, then soonest due, then no due date.
- **Currencies are never added together.** Each currency has its own totals.
- **Read-only, no database change.** It reads existing data; "last reminder" is the latest reminder the email service accepted (a failed send does not count). Reminders are still sent one at a time from the invoice page; this page does not send anything.

## Scheduled payment reminders

- **Opt-in, per invoice, never a default.** Automatic emails reach a client without the owner reading each one, so they are off until the owner switches them on for an invoice, confirming the client's address. The screen states the plan in words first. Switching on never sends anything at once.
- **The plan is fixed and gentle:** the first reminder the day after the due date, then one every 7 days, 3 in all, then it stops. It also stops when the invoice is paid, cancelled, the share link is turned off, or the owner turns it off. An invoice needs a due date to use it.
- **Same checks as a manual reminder.** The job calls the same code, so it needs a Sent invoice with money owed, the active share link, the 3-day gap since any earlier reminder (a manual one counts) and the shared daily email cap. A manual reminder sent meanwhile simply postpones the next automatic one.
- **Sent once, never twice.** Each due schedule is claimed in one atomic database update before anything is emailed, so two overlapping runs cannot both send. If a run dies after claiming, that reminder is skipped, never doubled.
- **Failures are visible, not silent.** If the email service refuses, it tries again the next day and stops after 3 refusals in a row, with the reason shown on the invoice. Plan limits, the daily cap and the 3-day gap defer instead of failing.
- **The invoice link uses the address the owner was on when switching it on**, because the job has no browser. That avoids relying on a setting that could be stale.
- **When it runs:** `vercel.json` has a second daily job at 03:30 UTC (about 09:00 in India). On Vercel's free Hobby plan the exact minute can drift by up to an hour. Both jobs use `CRON_SECRET`; without it nothing runs.
- **Honest wording:** "sent" means the email service accepted it, not that it was delivered or read. Each automatic send is recorded in the activity log.

## Proposal sharing and emailing

- **Same link, same panel.** A proposal uses the existing share links and email sending. Only a Sent (or Accepted or Rejected) proposal can be shared, never a draft. No database change was needed.
- **Its own loader and page.** A proposal has no lines, tax or totals, so it is built by `loadPublicProposal` and shown by `PublicProposalView`. The money loader refuses proposals, and the proposal loader refuses everything else, so neither can show the wrong thing.
- **Only what is written.** Sections with an empty heading or body are left out, as in the owner's own PDF. A proposal with nothing to show gives the same "link is no longer available" page as a turned-off link.
- **The client sees the last saved version.** If the owner edits a shared proposal and saves, the link shows the new text. The proposal page says to press Save first. The date shown is the day it was created, because a proposal has no date of its own.
- **Email:** "Proposal from <business>", the link and the PDF attached, no money figures. The same limits apply (10 an hour, 25 a day).
- **No prices on purpose.** Money stays in quotations and invoices, where the backend calculates it. The proposal tells the client where to find the quotation.

## Sharing a client statement

- **A statement is not a document, so it has its own link table** (`statement_shares`, migration 0017). A link points at one client, one currency and one fixed period, chosen when the link is made. The owner decides exactly what the client sees, and a period cannot drift to cover more than was intended.
- **Live figures, fixed period.** The page and PDF are built with the same statement code as the owner's own page, from saved invoices, credit notes and payments. Nothing is stored in the link, so a payment recorded after the link was sent shows up on it.
- **What a client sees:** their own invoices, credit notes and payments with a running balance, the unpaid invoices and ageing, and the business details. No links into the owner's pages. The page is `noindex`, sends no referrer, and shows "no longer available" once the link is off.
- **Same rules as document links:** 43-character random token; one link per client + currency + period (making it again replaces the token, the old address dies at once and the counts reset); "turn off" keeps the row; real open counts only (browser beacon, not the owner, not within 30 minutes); the public PDF is limited to 20 a minute per link; at most 100 statement links per workspace. Deleting the client deletes its links.
- **Routes:** owner `POST` and `DELETE /api/clients/[id]/statement/share` (body: currency, from, to); public `/share/statement/[token]`, `/api/share/statement/[token]/pdf`, `/api/share/statement/[token]/view` (always 204).
- **Emailing a statement** is described in the next section.

## Emailing client statements

- **Same pattern as documents.** From the statement's share panel the owner emails the private link plus the PDF, from the business name, with replies going to the business. The email says who it is from, the period and the balance due; the figures come from saved records at the moment of sending, with the same statement code as the owner's own page.
- **Its own send log** (`statement_emails`, migration 0018), because a statement has no document row. Each email points at the statement's share link. "Emailed" means the email service accepted it, not that it was delivered or read.
- **One daily cap for everything.** The 25-a-day workspace cap and the 10-an-hour per-user limit now count documents, payment reminders and statements together (`emailsSentToday` adds the two logs). A refused send is not counted.
- **The link rules carry over.** The link is made if there is none for that period, but a link the owner turned off is never switched back on by sending. A client with no invoices in the chosen currency, or a bad period, is refused before anything is sent.
- **One recipient and a short note (600 characters)**, as with documents. The account export now includes the statement emails.

## Clients accept a quotation online

- **The link is the key.** Same trust as viewing: whoever holds the private link can answer. The client types their full name, ticks a box that names the total and the client, and presses Accept or Decline. Nothing is sent before that. The wording does not claim a legal signature: it records the client’s confirmation. A typed name is not a guaranteed legal e-signature; have a lawyer review this before relying on it for large contracts.
- **Only when it makes sense.** The quotation must be Sent (not draft, void or already answered) and not past its valid-until date (issue date + 30 days when none was set; no date at all means no expiry). The quotation row is locked while answering, so two answers at once cannot both win.
- **Final for the client, reopenable by the owner.** An answered quotation refuses further answers. The owner can set the status back to Sent to let the client answer again; earlier answers stay in the record.
- **The owner’s own visit never counts.** A signed-in owner opening the link gets a refusal, so previewing cannot answer for a client.
- **Evidence kept for the owner only** (`document_responses`, migration 0019): name, note, total and currency at that moment, the quotation’s content date, and the client’s IP address and browser. The IP and browser are never shown to the client. This is a decision that can be reversed if it is not wanted.
- **Edited-after warning.** Changing status does not touch `updated_at` (the content date). If the quotation is edited after an answer, the owner’s panel warns that the client accepted an earlier version.
- **Limits and notice.** 10 answers an hour per link and 30 per address. The owner gets an email and an audit entry; if either fails the answer is still saved.

## Accepted copy of the quotation PDF

- **A record both sides can hold.** After a client accepts online, the quotation PDF prints an "Accepted online by <name> on <date>" block with the total they accepted. It appears on the client’s download, the emailed PDF and the owner’s own PDF, because all of them use the same saved data.
- **Only from the saved answer.** The block is built from the stored response, never from the browser. The total is the one saved at acceptance time, which the backend calculated.
- **Only while Accepted.** A quotation that is Sent, declined, or reopened by the owner prints exactly as before. No database change.
- **Edits after acceptance are stated.** If the quotation was edited after it was accepted, the block says the figures above are the current ones and still shows the accepted total.
- **The name is called what it is:** "as typed by the client", not a verified signature.

## Pay by UPI on shared invoices

- **A shortcut, not a gateway.** The shared invoice shows a QR code and a "Pay with a UPI app" button (a standard `upi://pay` link). Money goes straight from the client to the owner’s UPI. QuoteCraft never touches it, so there are no fees, no Razorpay account and no compliance burden. Real online payment through a gateway was deliberately left for later.
- **Not confirmed automatically.** QuoteCraft cannot see a UPI payment, so an invoice stays unpaid until the owner records the payment. The page says so in plain words. Nothing claims "paid" without a recorded payment.
- **Amount from the backend.** The amount is the invoice balance (total − payments − credit notes), calculated on the server from saved records and written with integer arithmetic. The browser supplies nothing. The balance shown follows each recorded payment. The payer’s UPI app may still let them change the amount.
- **When it shows:** a Sent invoice, in INR, with a balance above zero, whose owner saved a UPI ID. Not for quotations, credit notes, paid, void or draft invoices, or other currencies.
- **UPI ID is validated** (name@bank, letters, digits, dot, dash, underscore) so it cannot inject extra parts into the link. Migration 0020 adds `business_profiles.upi_id` (nullable). The QR is generated on our server with the `qrcode` package and shown as an inline SVG image, so nothing is sent to an outside service.
- **Not in the PDF yet.** The PDF still shows only the free-text payment details.

## Emailing a payment receipt

- **Owner-initiated, per payment.** Each payment on an invoice has an Email receipt button. Nothing is sent automatically when a payment is recorded: a client is only emailed when the owner presses Send. Sending again is allowed (a client may lose it); the page shows the latest send.
- **Same figures as the receipt download.** Both use `loadReceiptData`, which reads the saved payment, invoice and business profile. The balance is as it stood right after that payment, so an older receipt never shows a later balance. The email says "paid in full" when nothing is left.
- **Receipt PDF attached, no private link.** The email does not need a share link, so it works even if the owner turned the link off.
- **Same limits as every other email.** It is logged in `document_emails` with kind `receipt` and the payment it was for (migration 0021, additive `payment_id`, set to null if the payment is deleted so the daily count stays honest). It counts toward the 10-an-hour and 25-a-day limits. It does not appear under document emails or reminders.
- **Honest wording.** "Emailed" means the email service accepted it, not that it was delivered or read. A failed send is logged in plain words and shown as a failure, never as sent. A cancelled invoice cannot have receipts emailed.

## Reminding several unpaid invoices at once

- **A convenience on top of the single reminder, not a new way to email.** Every invoice in a batch goes through the same `sendInvoiceReminder` as a single reminder: it must be Sent and still owe money, the balance and dates are read from saved records, it is never repeated within 3 days, and it counts toward the 25-a-day cap. No migration.
- **Choose, review, then send.** The owner picks the invoices, sees the exact list (invoice, client, address, balance) and confirms. The request must carry an explicit confirm flag. Nothing is ever sent automatically by this feature.
- **The browser can only send invoice ids.** Each reminder goes to the client’s SAVED email. A typed address in the request is ignored, so the feature cannot be used to email arbitrary people. An invoice from another workspace is reported as not found. Clients with no saved email, a turned-off share link or a recent reminder are shown with the reason and cannot be selected.
- **Small batches.** At most 10 per batch, the same as the hourly email limit; each real send uses one of the user’s 10 emails an hour.
- **It stops instead of skipping ahead.** When the daily or hourly limit is reached, the rest are marked "not sent" and the screen says why. A sender-setup problem (not configured, sandbox, unverified domain) also stops the batch. A single refused email is shown as failed and the rest continue.
- **One email per invoice.** A client with several unpaid invoices gets one reminder per invoice, not one combined email. A combined statement-style reminder is a possible later step.
- **Honest results.** The result list says Sent, Not sent (with the reason) or Failed per invoice. "Sent" means the email service accepted it, not that it was delivered or read.

## Combined reminder per client

- **Optional, in the same batch screen.** After choosing invoices, the review step offers "Combine each client’s invoices into one email" when at least two chosen invoices share a client. Off by default, so nothing changes unless the owner ticks it. The review shows exactly how many emails will go and which invoices are in each.
- **One email per client and currency.** The email lists every invoice with its due date, balance and its own private link, plus the total. The total is added up by the server from saved balances. Amounts in different currencies are never added together: a client with INR and USD invoices gets two emails. A client with a single chosen invoice, or an invoice with no saved client, is sent the normal single reminder.
- **Same per-invoice rules.** Inside the combined email each invoice must still be Sent and owe money, have its share link on, and not have been reminded in the last 3 days. An invoice that fails is LEFT OUT and reported with the reason, never silently included, and the total only covers what is listed.
- **Logging and the cap.** One `document_emails` row per listed invoice, so each shows its own "last reminder" and cooldown. The rows share an `email_group` id (migration 0022, additive, nullable), and the daily cap counts distinct groups, so the combined email counts as ONE email, not one per invoice. Every other email still counts as itself. The hourly limit is also used once per email.
- **Same safety as the batch.** Addresses are the client’s saved ones, never typed in the browser; a batch holds at most 10 invoices; it stops at the hourly or daily limit or a sender-setup problem; a failed send is logged as failed in plain words.

## Scheduled invoice sending

- **One date per invoice.** On a draft or Sent invoice the owner can choose a date (tomorrow up to 90 days ahead) and an address; the invoice is emailed then. Saving again replaces the earlier schedule. Table `send_schedules` (migration 0023, additive, one row per invoice).
- **Rides the existing daily job.** It is sent at about 9 am India time on the chosen date by the same daily reminders cron, not a new cron, because Vercel Hobby limits the number of crons. A schedule is therefore "that day", not an exact minute.
- **Re-checked when it runs.** Paid or cancelled invoices are not sent (the schedule is cancelled with a note). If the invoice was already emailed to that address after scheduling, it is skipped, so the client never gets it twice. The latest saved version of the invoice is what is sent.
- **Draft handling.** A draft is marked Sent only at the moment of sending, and put back to draft if that send fails.
- **Same limits and logging.** It goes through the normal invoice email path: daily cap, hourly limit, sender checks, `document_emails` log. If the daily cap is full it is moved to the next day; any other failure is marked Failed with a plain note and is NOT retried, so the owner decides.
- **Owner stays in control.** The owner can cancel until it runs. Nothing is scheduled without an explicit action, and "Sent" still means only that the email service accepted the email.

## Escalating tone for automatic reminders

- **Only the automatic schedule changes.** Reminder 1 keeps the friendly "Payment reminder" wording. Reminder 2 is "Second reminder" and says payment has not been received yet, asking the client to pay or say what is holding it up. Reminder 3 is "Final reminder": the balance is still outstanding, please pay now or reply to agree a date. Manual, batch and combined reminders are unchanged. No migration.
- **Fixed wording, never generated.** The text is written in code, not by AI. It never threatens, mentions legal action, interest or fees, because the app does not know the owner's terms and a wrong claim could harm the owner.
- **Stage comes from the saved count.** The job derives the stage from how many automatic reminders were already sent, so a manual reminder in between does not skip a stage. The amounts and days late still come from saved records.
- **Before the due date** the wording stays friendly whatever the stage. Every message still says "if you have already paid, please ignore this".

## Automatic reminder panel: which wording is next

- The invoice's automatic-reminder box now says which reminder is next (friendly, second or final), when it goes out, and the date the last automatic one was sent. Display only: it reads the saved count and dates, changes nothing about when or what is sent. No migration.

## Owner morning digest

- **Off until the owner switches it on** (Settings → Daily summary email). Table `owner_digests`, one row per workspace (migration 0024, additive). Switching it on sends nothing at once, and needs email to be set up.
- **Only to the owner.** It goes to the owner's own verified sign-in address, never to a client, and an unverified address gets nothing. Because it is not a client email it is not written to `document_emails` and does not use the 25-a-day client-email cap.
- **Rides the existing daily job** (about 9 am India time), because Vercel Hobby limits the number of crons. The India day is claimed in one atomic update before anything is built or sent, so overlapping runs cannot send it twice. A refused send is logged and not retried that day.
- **Only saved facts, added up by the server.** Overdue (count, total, the 5 most overdue), what became overdue yesterday, what is due in the next 3 days, payments recorded for yesterday, quotations a client answered yesterday, emails that went out or failed yesterday, and scheduled sends that failed. Currencies are never added together. "Sent" still means the email service accepted it, not that it was delivered.
- **Quiet days send nothing.** If there is nothing at all to report, no email is sent. Names typed by people are escaped and kept to one line.
- **Limit:** with the sandbox sender (`resend.dev`) it only reaches the Resend account owner's address; a verified domain is needed for it to reach any other owner.

## Automatic reminders for a whole client, and a custom plan

- **A custom plan within limits.** The owner can choose the days before the first reminder (0 to 30; 0 is the due date), the gap between reminders (3 to 30) and how many in all (1 to 6). The gap cannot be under 3 days because a reminder is never repeated within 3 days anyway, and more than 6 stops being a reminder. The server checks the limits every time. The default stays: the day after the due date, then weekly, 3 in all. Nothing already running changes. Migration 0025 adds `every_days` and `max_count` to `reminder_schedules` with those defaults.
- **Wording follows the plan.** The first reminder is friendly, the last of several is "Final reminder", the ones between are "Second reminder". A plan of one reminder is just the friendly one.
- **One switch per client, built on the per-invoice schedules.** On a client's page the owner can turn on automatic reminders for all of that client's unpaid invoices. It does not send anything itself: the daily job gives each covered invoice (Sent, a due date, money owed) its own reminder schedule, and the existing job handles it exactly like one set up by hand. So every earlier safety still applies: the invoice must still be Sent with a balance, the share link must be on, the 3-day gap, the daily email cap, stop on paid or cancelled.
- **Never sent at once, and honest about reach.** The first reminder never goes the same day it is switched on; an invoice that is already overdue starts tomorrow. The screen says how many invoices it covers right now and how many are already overdue before the owner confirms. New invoices for that client are picked up each morning.
- **The owner stays in control per invoice.** An invoice the owner turned off by hand is never switched back on by the rule. Switching an invoice on by hand takes it over from the rule. Turning the client rule off stops the schedules it created (and says why on each invoice), but leaves ones the owner set up by hand alone. Schedules created by a rule are marked `from_client_rule`.
- **Table `client_reminder_rules`** (migration 0025, one row per client, deleted with the client). It keeps the address the owner confirmed, the reply-to, the site address (the job has no browser) and the plan. Included in the data export.

## Privacy policy, terms and contact pages

- **Why:** the site asked for a name, email and later clients' business data with no policy, no terms and no way to contact anyone. That is the biggest trust gap and, under India's DPDP Act, a privacy notice is expected. Pages: `/privacy`, `/terms`, `/contact`, open to everyone (the sign-in guard in `src/proxy.ts` does not cover them), linked from a shared footer and from the sign-up form.
- **Written from what the product really does**, not generic text: what is collected (including the IP and browser kept for a client's online acceptance, shown only to the owner), the processors (Vercel, Neon, Resend, the AI provider, Razorpay only when paid plans are on), that the AI only receives the brief and section titles and never produces prices or totals, the single sign-in cookie and no trackers, export and deletion in Settings → Your data. If the product starts collecting or sharing something new (analytics, a new provider), the policy and its date must change in the same change.
- **Operator is an individual** (Swapnil Kanthiwar), because no company exists yet. When one does, change `SITE.operator` in `src/lib/site.ts` and the wording in the pages.
- **The support email is a public setting** (`NEXT_PUBLIC_SUPPORT_EMAIL`), not hard-coded and not in the repo. Until it is set the pages say "a support email address that is being set up", never a made-up address. It is set on Vercel and needs a redeploy to show.
- **Free period, then a subscription:** the terms and home page say the product is free for an introductory period, that a subscription may be needed afterwards, that the user is told in the product and by email first, never charged without choosing to subscribe, and can always export their data. No number of days is promised. The in-app trial banner and end-of-trial popup are built (see "Free trial" below); the "trial ends soon" email is built too (see "Trial ending email" below).
- **Drafts to be reviewed by a lawyer.** These are plain-language drafts, not legal advice. Points to check: the liability limit, governing law and courts, DPDP wording and the grievance contact, and the statement about the free-tier AI provider's use of prompts.

## Client "I have paid" notice

- **A claim, never a payment.** QuoteCraft cannot see a UPI or bank payment, so a client pressing "I have paid" on the shared invoice only sends the owner a note. Nothing becomes Paid, no payment or receipt is created, and the client page never says the money was received: it says the sender checks their own account and marks it paid themselves. The owner confirms with one press after looking at their account.
- **What the client gives:** their name, the amount (default the balance), the date, an optional bank/UPI reference, and a ticked confirmation. The server works out the real balance from saved payments and credit notes and refuses an amount that is zero or above it, a future date or one over a year old. Only the link is trusted: no sign-in. The owner's own signed-in visit cannot file one. Rate limited per link (10 an hour) and per address (20 an hour), and at most 3 notices wait on one invoice.
- **What the owner sees:** an email ("<client> says they paid <invoice>", marked as only their word) and a panel on the invoice. "Record ₹x" makes a real payment through the same code as one entered by hand (so the balance, receipt number and Paid status all follow), using the amount and date the client gave and the method the owner picks; a double click records one payment. If the invoice meanwhile owes less than claimed, it is not recorded and the owner is told to dismiss it and record the real amount. "It did not arrive" dismisses it. Table `payment_claims` (migration 0026); recorded notices keep a link to the payment, set to null if the payment is deleted. Included in the data export and the privacy policy.
- **Reminders wait.** While a notice has been waiting for less than 7 days, single, batch and combined reminders leave that invoice out with the reason, and the automatic job defers a day at a time instead of sending or failing. Dismissing or recording resumes or ends them. After 7 days an ignored notice stops pausing reminders, so it cannot silence them for ever.
- **Not built (on purpose):** the owner cannot change the amount when recording (a different amount is dismissed and entered by hand), and the daily summary does not yet count waiting notices.

## Free trial, then a subscription prompt

- **Gated by billing.** Nothing about the trial shows or applies while billing is off (the four `RAZORPAY_*` variables): we never ask for a subscription nobody can buy, and everyone stays on "beta". The moment billing is switched on, the trial starts to count.
- **No migration.** The trial runs from the owner's sign-up day (India time), or from the optional `TRIAL_LAUNCH_DATE` if that is later, so accounts that already exist get a full trial instead of expiring the day billing starts. Length is `TRIAL_DAYS` (1 to 60). The default of 14 is a PLACEHOLDER: the public pages promise no number.
- **During the trial** the plan is "Free trial" with Pro-level limits, decided on the server in `planOf`, so the limits cannot be dodged from the browser. A slim banner shows the days left, and turns amber for the last 3 days.
- **After the trial** the account falls to the Free plan's limits (server-enforced). It is never locked out: documents stay readable, data export stays open (promised in the terms). A popup shown at most once a day (remembered in the browser) offers Subscribe, "Not now", plan comparison and data download. Paying moves the account to Pro through the existing Razorpay flow; Razorpay's word still decides who is Pro.
- **Not built:** the "your trial ends in 3 days" email that the terms promise. It needs a once-only record (a small table) and rides the daily job; do it before billing is switched on.

## Trial ending email

- **One email, once.** In the last 3 days of the trial each owner gets a single plain email: the end date, that the account and data stay theirs and can be downloaded, what the Free plan keeps (10 documents, 5 AI drafts, 1 repeating invoice), the Pro price, that nothing is charged unless they choose to subscribe, and a link to Plan & billing. It rides the existing daily job (`trialNotices` in its response); no new cron entry.
- **Only when it is true.** Nothing is sent while billing is off (the trial does not exist then), to subscribers (including paid-up cancelled ones), to unverified addresses, or to anyone whose trial is already over or has more than 3 days left. It goes only to the owner's own sign-in address, never to a client, and does not count against the client email limits. The trial end date comes from the same code as the in-app banner, so the email and the banner never disagree (`TRIAL_DAYS`, `TRIAL_LAUNCH_DATE` included).
- **Never twice, retried if it failed.** Table `trial_notices` (migration 0027), one row per workspace ever. The row is inserted before sending, so overlapping runs cannot double-send. If the send fails the row is removed and the next day retries while the trial lasts; a notice missed for the whole window is not sent late. Included in the data export; deleted with the workspace.
- **Wording kept the same as the Terms:** no threat, no invented deadline, no "last chance". The Terms promise ("a clear message in the product and an email first") is now met by the banner, the popup and this email.

## Email design pass (all ten emails)

- **One family.** Every email (verify, reset password, invoice/quotation/credit note, single and combined reminder, receipt, quotation answered, "I have paid" notice, daily summary, trial ending) is built from the same blocks in `src/lib/email/templates.ts` (`emailFrame`, `amountCard`, `ctaButton`, `linkFallback`, `quoteBox`, `fineLines`, palette `C`). Brand colours are the app's own tokens (ink, indigo to violet gradient, lavender). Centred 600px card, dark gradient header with the sender's initial and name, gradient accent line, quiet footer. Every gradient sits on a solid colour first, so mail apps that ignore gradients still show the brand colours. No images, scripts or web fonts; a small mobile rule trims padding and hides the header label under 480px. Checked in a real browser engine at 320, 375 and 720px, with no sideways scroll.
- **The bill block.** Client emails now show the amount that matters in large type (what is still owed, else the total), a status pill (days overdue, due date, "Paid in full", "Accepted"), and the other figures underneath. Amounts still arrive already formatted by the server; nothing in an email calculates money.
- **Trust.** Client emails now say "Not sure this is genuine? Contact <business> directly at <reply address> before you pay anything", the full link is always printed under the button, and our own notifications say they are for the account owner only. The "I have paid" notice is labelled "Not yet confirmed by you". Text-only versions got the same line.
- **Known and left alone:** the combined reminder keeps its single friendly wording even when some invoices are late (no escalation across several invoices); the "attached PDF" line in a document email assumes the PDF is attached, as it always is today.

## Pay now: online invoice payments through the owner's own Razorpay

- **Whose money, whose account.** Each owner connects their OWN Razorpay (Settings > Online payments). The client pays on Razorpay's page and the money is settled by Razorpay to the owner. QuoteCraft never holds or moves funds, so it is not acting as a payment collector (no Route, no marketplace, no pooled account). Card and bank details never touch us. A separate decision from QuoteCraft's own subscription billing, which uses the platform's Razorpay keys.
- **Off until two things are true:** the server has `GATEWAY_ENCRYPTION_KEY` (32+ chars; never change it afterwards or saved keys cannot be read), and the owner connected and switched on Pay now. UPI payment on the invoice link stays as the free fallback ("Or pay by UPI").
- **Secrets.** Key ID and Key Secret are tested against Razorpay (a harmless read) before saving, then stored encrypted (AES-256-GCM, fresh nonce, tamper-evident). The secret is never returned to the browser, logged, or put in the data export; only a hint (first and last characters) is shown. We generate the webhook secret and show it ONCE to paste into Razorpay; connecting again rotates the secret and the webhook address. Connect attempts are rate limited (8 an hour).
- **Amount.** Always worked out on the server from the saved invoice (total less payments and credit notes), never from the browser. Rupee invoices only; sent, unpaid invoices only. One payment page per balance is reused for 24 hours; each page lasts 3 days; partial payment is off.
- **Marking paid only on Razorpay's signed word.** The return from Razorpay says "being confirmed", never "received". The owner-specific webhook address (random token, not guessable) must carry a valid HMAC over the exact raw body under THAT owner's secret; the payment link in it must be one we made for the same workspace; the amount paid must equal the amount we asked for. Then one payment is recorded through the same code as a hand-entered one (so receipt number, balance and Paid status all follow), claimed with an atomic status change so retries, replays and simultaneous deliveries record once. It still records after the owner switches Pay now off, because the client already paid.
- **When it cannot be recorded safely** (different amount, invoice settled meanwhile) it is flagged "Needs your review" on the invoice with a plain note, never guessed at.
- **Not built:** automatic receipt email to the client on an online payment (nothing is emailed automatically without an owner action; the daily summary counts the payment), refunds, partial or instalment online payments, non-rupee invoices, other gateways, the owner's Razorpay fees shown in the app. Tested only with a stubbed Razorpay; never against the real Razorpay (no account yet).

## Small batch: UPI QR in the PDF, corrected notice amounts, summary and review follow-ups, combined reminder tone

- **UPI QR in the invoice PDF.** The PDF a client downloads from the link, or gets attached to an email, now carries a scannable UPI code when the invoice is an unpaid rupee one and the owner saved a UPI ID. The amount inside the code is the balance WHEN THE PDF WAS MADE, and the printed block says so with the date ("if you have paid part of it since, change the amount in your app"), so a stale PDF cannot mislead. Not added to the owner's own preview download (that one is built from the unsaved form).
- **Record a client's notice with a corrected amount.** The owner can change the amount before recording (what really reached their account). It is read by the money engine, must be above zero, and cannot exceed the balance. The recorded payment's note says what the client claimed if it differs. A bad amount records nothing and the notice stays waiting.
- **Daily summary: "Waiting for you".** Client payment notices still waiting and online payments flagged for review are counted in the morning email, every day until dealt with (unlike the other lines, which are about yesterday). A day with only these now sends the email.
- **Flagged online payments can be resolved.** "I have dealt with this" marks one resolved (status `resolved`, no migration: the status is a plain text column). It never records money; the text tells the owner to record it under Payments if it really arrived. Only a flagged one can be resolved, once, inside its own workspace.
- **Combined reminder tone follows lateness:** friendly when nothing is late; "payment reminder" with the count of late ones when some are; from 30 days late on the oldest, the same firmer (still polite) wording as the second single reminder. No fees, no legal claims, never "final".

## Small batch 2: automatic receipt for online payments, copy message with link, money received card

- **Automatic receipt (opt-in, migration 0029 `payment_gateways.auto_receipt`, default off).** When on, and only after an online payment has been safely recorded, the client is emailed the receipt (PDF attached) through the existing receipt code, so it counts toward the shared daily email limit and appears in the email log. It goes ONLY to the email saved on the invoice's client, never to an address from anywhere else, with replies to the business email (or the owner's sign-in address). It is best effort: a missing client email, email not set up, the daily cap or a provider error never undoes or delays the payment; the owner sees a plain note on the online payment ("Receipt emailed to ...", or why not). Sent once: it is tied to the one-time recording of the payment, so a replayed webhook cannot send a second. Replacing the Razorpay keys keeps the switch.
- **Copy message with link.** The share panel gets "Copy message with link" (and, for an invoice with a balance, "Copy reminder message"): fixed wording written in code (`src/lib/share/share-message.ts`), figures from saved records, one line per typed field, no threats, fees or legal claims. The owner pastes it into WhatsApp or SMS and sends it themselves; nothing is sent from the app. The copy-link button already existed.
- **Money received this month.** An overview card adds up payments dated in the current India month (rupees only, other currencies never added in, with a note), split into paid online (payments recorded from a confirmed Razorpay payment) and recorded by the owner.

## Production hardening (no migration)

Audit first: security headers, CSP, health check, structured logs, per-user and per-link limits, cron secret and sign-in lockout already existed. These real gaps were closed:

- **Daily housekeeping (`src/lib/maintenance.ts`).** Rides the existing daily job (no new cron entry). Deletes request counters whose window ended over a day ago (ours and Better Auth's: per-visitor-address rows only ever grew), sessions and reset/verification links expired over a day ago. Never touches documents, payments, clients or the audit trail. Response key `maintenance`.
- **Isolated daily steps.** The first step (reminders) is now wrapped like the others, so one failure cannot hide the other counts or stop the later steps; it logs `reminders.run_failed` at error level.
- **Settings check (`src/lib/config-check.ts`).** Pure function listing missing or half-set settings by NAME with plain advice (never a value): database, auth secret, public URL (https, not localhost, on the live site), cron secret, half-set email, Resend test sender on the live site, half-set billing, short encryption key, half-set bot check, missing support email. The daily job logs `config.problems` (names only) when something is wrong; response key `configProblems` is a count.
- **Limits on public endpoints that had none:** the "opened" counters for shared documents and statements (120/hour per address; over the limit it still answers 204 and just stops counting), the owner payment webhook and the billing webhook (600/minute per address, generous for Razorpay retries). Billing webhook also refuses bodies over 100 KB like the other. If the limiter itself fails the request goes through.
- **`global-error.tsx`.** A last-resort page for a crash in the top-level layout, with inline styles only.
- **Not done / needs the user:** uptime monitor, Sentry, Vercel alerts, Neon backup window and a separate production database remain account-side steps (docs/monitoring.md).

## Financial-year document numbers (migration 0030)

Design in `docs/design-fy-invoice-numbers.md`. Decisions confirmed by the owner: new accounts start on financial-year numbering; hyphens, not slashes.

- **Format:** `INV-2026-27-0007` (also QT, CN, RCT). 16 characters for invoices and credit notes, the GST maximum.
- **Setting:** `workspaces.number_style` (`calendar` | `financial`). The column default is `calendar`, so every EXISTING account is unchanged without a data update; the sign-up hook creates new accounts with `financial`. Settings > Document numbers shows the real next invoice number in each style. Applies to new documents only; issued numbers never change. Only one user exists per workspace today, so there is no separate owner-role check yet (add one with team roles).
- **Counters:** the existing `document_counters.year` is reused. Calendar rows keep 2026; financial rows use 202627. No collision and no change to existing rows.
- **Which year:** the financial year containing today's date in India at first save (same basis as before). 1 April restarts at 0001.
- **Limit:** a financial-year invoice or credit-note series stops at 9,999 (`NumberSeriesFullError`, rolled back with the save, plain message; repeating invoices record the reason). Quotations and receipts are not tax documents and are not capped.
- **Not changed:** search, PDFs, emails, share pages, statements and the GST register need no change (nothing parses numbers).
- **Needs an accountant:** switching mid-year gives two series in one financial year; GST filing lists series by range, but confirm.

## Client portal (migration 0031)

Design in `docs/design-client-portal.md`. Owner decisions: a private link only (no client accounts); open items plus the last 12 months; proposals left out.

- **One link per client** (`client_portals`, unique per client, 43-character token, on/off, real opened counts). `/portal/<token>` lists that client's ISSUED quotations, invoices and credit notes. Never drafts, cancelled documents, proposals, other clients, or documents typed with the client's name but not linked to the saved client (the owner panel says how many are left out).
- **Open items always, history 12 months, 50 rows at most** (open items first, so the cap only ever trims old history; the page says how many are not listed). Open = a Sent invoice with a balance, or a Sent quotation not yet expired. Totals per currency (still to pay, how many are past due) come from the saved totals, payments and issued credit notes, the same figures as the overdue report. Nothing is recalculated in the browser.
- **No new access paths.** A row is a plain link to `/portal/<token>/d/<document id>`, which checks the document belongs to that client and workspace, then redirects to that document's own `/share/<token>` (making the link if there is none, via `ensureShare`, which never replaces an existing token). Accepting, "I have paid", Pay now, PDFs, limits and real view counts therefore work exactly as from a directly sent link. It is a plain `<a>`, not a prefetched Next link.
- **A document link the owner turned off stays off:** such a document is left out of the portal and the redirect refuses it.
- **Public routes limited per address** (120 an hour): the open-a-document redirect and the portal opened-count beacon; the beacon never counts the owner's own signed-in visit and counts again only after 30 minutes. A turned-off, replaced or unknown portal link all look the same (not found). Pages send `noindex` and no referrer (public layout).
- **Owner side:** "Client portal" panel on the client page (create, copy, preview, copy message with link, new link, turn off, opened counts) with a plain warning that anyone with the link sees all of that client's current documents and balances. Audit entries `portal.create` / `portal.revoke`. The account export lists portals WITHOUT the token. Privacy page mentions it.
- **Not built:** client accounts or sign-in, emailing the portal link from the app (copy and paste only), statements inside the portal, a pay-everything button, proposals.
- **Never run:** against a real browser, or a real WhatsApp preview of the link.

## GSTR-1 preparation and export (no migration)

Design in `docs/design-gstr1-export.md`. Decisions: version 1 gives screen tables and one CSV per table, NOT the portal JSON (GSTN publishes no official schema and nothing here can be tested against the portal); numbering gaps are listed for the accountant; goods lines without a unit are flagged, not guessed.

- **Page `/reports/gstr1`** (linked from Invoices and from the GST sales register) and **CSV `/api/reports/gstr1?table=...&from=...&to=...`** (same per-user export limit and activity-log entry as the register). Default period: last whole month; quick links for last month, this month and each quarter of the financial year.
- **Tables:** 4A B2B, 5 B2CL, 7 B2CS, 9B CDNR, 9B CDNUR, 12 HSN/SAC, 13 documents issued. Code: `src/lib/reports/gstr1.ts`; page: `src/components/reports/gstr1-view.tsx` (brand tokens only: surface, border, lavender-soft, indigo, ink, warning/danger/success; a test fails if a hard-coded colour appears).
- **Figures:** per document from the money engine (`computeQuoteForm`), per rate. Line-level tax for the HSN table is the engine's rate-level tax shared across the lines of that rate with the engine's exact `shareDiscount`, so lines always add back to the document. Tables are sums of per-document figures; a test checks the tables and the HSN summary equal the sales register to the paisa.
- **Inclusion:** the sales register's rules (issued invoices by invoice date, issued credit notes by their own date, cancelled invoices only with an issued credit note). Rupee documents only.
- **Place of supply:** CGST+SGST uses the seller's state (from the GSTIN, else the profile's state); IGST uses the buyer's state from the client's GSTIN, else the saved state text (names, codes and common spellings are understood). Unknown = not placed, listed as "fix", left out of the tables.
- **Buyer type:** a saved client with a GSTIN is registered; anything else (including a typed name with no saved client, flagged "check") is unregistered. B2CL = unregistered, inter-state, invoice value ABOVE Rs 1,00,000 (the limit was Rs 2,50,000 until July 2024; confirm with the accountant). Credit notes against B2CL invoices go to CDNUR; against small unregistered sales they are netted (negative) into Table 7; against registered buyers go to CDNR with the original invoice number and date.
- **Table 12:** HSN codes starting 99 are services (unit "NA"); goods get a blank unit and a "check" note because the product stores no unit. Credit notes subtract. Description is cut to 30 characters.
- **Table 13:** series found by splitting the number at its trailing digits; range, total, cancelled count, and every number in the range that is not an issued or cancelled document in the period (draft, deleted, or dated in another period) is listed.
- **Left out and said so on the page:** exports and SEZ (6A, 6B), nil/exempt/non-GST (8), reverse charge, e-commerce (14, 15), advances (11), amendments (9A, 9C, 10), cess, other-currency documents.
- **Never tested against the real GST portal or Offline Tool.** The page opens with a "not a filed return" notice.

## Optional unit box on line items (no migration)

Follow-up to GSTR-1: Table 12 needs a unit of measure for goods and the product stored none.

- **What is saved:** an optional `unit` on each line, inside the document's saved content (so no migration). It is one of the 43 GST unit quantity codes (`src/lib/quotation/units.ts`: NOS, PCS, KGS, LTR, MTR, BOX, SET, OTH and so on). Blank is always fine. The code is what is saved and printed (as on Indian invoices, "2 NOS", "5 KGS"); the dropdown shows the longer name ("Kilograms (KGS)"). A value outside the list is refused by the same field checks as an HSN code ("Choose a unit from the list, or leave it blank."), so a hand-made request cannot save a unit GSTR-1 would reject.
- **Where it shows:** the line-item form (a dropdown next to HSN and the line's GST %), the PDF (small and muted under the quantity), the shared page (under the quantity), and the GSTR-1 HSN table. Quotations, invoices, credit notes, templates and repeating invoices all carry it because they share the same line shape. The AI line suggestions do not set one.
- **Amounts are untouched:** the unit never enters the money engine (a test checks totals are identical with and without it).
- **GSTR-1:** goods lines use their saved unit as the unit in Table 12; services (HSN codes starting 99) still report "NA" whatever is chosen; a goods line with no unit is still flagged, now with "Pick a unit on the line items, then save again".
- **Not done:** units for hours or days (not GST unit codes: services report NA), converting units, per-unit pricing rules.

## Multi-currency documents (migration 0032)

Design: `docs/design-multi-currency.md`. Approved with the owner's rate (option B) and a default currency per client.

- **Pick the currency on the document.** A Currency dropdown on every quotation, invoice and credit note form: INR, USD, EUR, GBP, AED, AUD, CAD, SGD (one list in `src/lib/money/currencies.ts`; the saved-document check and the client default read the same list). Typed prices are kept as typed and re-checked against the new currency's decimals; nothing is converted.
- **Locked when it matters.** A saved document's currency can change only while it is a draft with no payment, online payment, payment notice, client reply or credit note (`currencyInUse` in `documents/repo.ts`, message in `credit.ts`). A credit note is always in its invoice's currency (already enforced; the box is disabled).
- **Display.** `formatMoney` now picks the digit grouping from the currency (lakhs only for INR). AUD, CAD and SGD use the US style so they print A$, CA$ and SGD, never a bare "$" that could be read as US dollars. Every listed currency prints only characters the PDF font has; the rupee sign in free text is drawn in the symbol font (`WithRupee`).
- **Tax.** Going to a foreign currency switches GST to "No tax" (going back restores it); IGST stays available. A neutral note says exports are usually supplied without GST under a LUT and to confirm with an accountant. An optional "Tax note" (200 characters, plain text, never part of any amount) has a one-tap export wording. We do not decide what is legally right.
- **The owner's rate, never ours.** Optional "Rate you used: ₹ for 1 <currency>" (up to 4 decimals, at most 1,00,000) and a rate date. The server works the rupee value in whole paise with bigint, rounded half up once (`toInrMinor`), and prints "Value in rupees ... at the supplier's rate of ₹X per USD as on <date>" on the PDF and shared page. No live or historical rates, no AI. A rate belongs to one date, so copies, invoices made from a quotation, repeating invoices and templates start without it (`withoutRate`); credit notes keep their invoice's.
- **Client default currency.** `clients.currency` (nullable; blank or INR = rupees). Picking a saved client (or opening a document from a client's page) starts a new document in that currency unless the owner already chose one. Shown on the client form as "Usually invoiced in".
- **Still rupee-only on purpose:** Pay now, the UPI QR, amount in words, GST register, GSTR-1 (foreign documents are left out and counted), "Received in <month>". A foreign invoice's page shows the business's payment details; Settings now hints to add SWIFT/BIC and IBAN.
- **Not built:** live rates, GSTR-1 Table 6A and LUT bookkeeping (the rupee value is the basis for it later), foreign card/PayPal payments, two currencies on one document, converting old documents, bank charges and exchange gains.

## Installable app (PWA) (no migration)

Design: `docs/design-pwa.md`. Built with the owner's choices: offline page only, no push notifications, icon generated from the logo tile.

- **Installable, not offline.** QuoteCraft keeps all money data on the server, so the app installs (home-screen icon, full screen, faster start) but still needs a connection to show or save anything. Nothing in the product says it "works offline".
- **Manifest** (`src/app/manifest.ts`): standalone, starts at `/dashboard` (signed out, the normal sign-in redirect), brand indigo theme and canvas background (a test checks they equal the values in `globals.css`), shortcuts to New quotation, New invoice and Clients. Icons are drawn at build time (`src/app/pwa-icons/[name]/route.tsx`, constants in `src/lib/pwa.ts`): 192 and 512 rounded tiles, a full-bleed maskable 512 with the letter inside the safe zone, and an Apple 180. No image files are committed.
- **Service worker** (`public/sw.js`, about 60 lines, tested by running it against a faked browser): never stores pages, API replies, PDFs, shared links or anything per-person. It keeps only the public offline page, the app icons and the hashed `/_next/static/` files. Pages always load from the network first; only a real network failure shows `/offline` (a server error is passed on as it is). `/api/`, the worker file itself, other sites and every non-GET request are left completely alone. Old `qc-` caches are deleted when a new version takes over, and other people's caches are never touched. The file is served `no-cache` (`next.config.ts`) so a faulty worker can be replaced at once. It is registered only in production, from the signed-in app shell (`RegisterServiceWorker`); once registered in a browser it covers the whole site, but it only does the network-first fallback, so public share and portal pages behave as before.
- **Install card** in Settings (`install-app.tsx`): a button only when the browser offers installing, the Share then Add to Home Screen steps on iPhone Safari, a short "installed" line when already installed, and nothing at all otherwise. It never pops up on its own.
- **Full-screen fit:** `viewport-fit=cover` only on the signed-in app (not on public pages), with safe-area padding on the top bar, the phone tab bar and the page bottom. Zero padding on ordinary browsers.
- **Change from the design note:** sign-out does not ask the worker to clear its caches. Nothing private is cached, and clearing would only remove the offline page. The worker still understands a `clear-caches` message for later use.
- **Not built:** push notifications (needs a migration, two keys and a sender), offline reading or editing of documents, background sync, store listings.
- **Not verified here:** a real install, the install prompt, and the worker running in a real browser (no dev server is opened on the owner's machine). After the deploy, check the live `/manifest.webmanifest`, `/sw.js` and the icons, then try install and airplane mode on a phone.

## Invoices and credit notes are numbered when issued (no migration)

Design: `docs/design-number-on-issue.md`. Built with the recommended answers: invoices and credit notes only, payments and credit notes need an issued invoice, numbered documents cannot be deleted.

- **The rule.** An invoice or credit note gets its number when it leaves Draft (marked Sent or Paid), not when first saved. A number is then never changed, removed or reused, even if the document goes back to Draft. A discarded draft therefore leaves no hole in a series GST expects to be consecutive. Quotations (and receipts, made at the moment of payment) are numbered exactly as before.
- **One function does it** (`ensureNumber` in `documents/numbers.ts`): it locks the document row, numbers it only if it has no number, and runs inside the same transaction as the status change (`changeDocumentStatus` in `documents/repo.ts`), so either both happen or neither. Two documents issued at the same moment get different, consecutive numbers; the same document issued twice at once is numbered once. `setDocumentStatus` still answers true or false for older callers.
- **Cancelling a draft does not use a number** (a change from the design note): a draft that is cancelled was never issued, so it stays unnumbered and can still be deleted. Cancelling an issued invoice keeps its number and lists it as cancelled in GSTR-1 Table 13.
- **Series full** (financial-year style, 9,999 used) now appears when marking Sent, with the same message; the document stays a draft and nothing is used up. A scheduled send that hits it fails with that note and emails nothing. A scheduled send gives the number first; if the email then fails and it goes back to draft, the number stays with the invoice and a retry reuses it.
- **Payments and credit notes need an issued invoice.** Recording a payment on a draft is refused ("Mark the invoice as Sent first"), a credit note can only be written against a non-draft invoice, and the payments box on a draft says so and hides the buttons. `reconcileInvoice` also refuses to move an unnumbered draft to Paid or Cancelled by itself.
- **Numbered invoices and credit notes cannot be deleted** (`removeDocument`, answers `numbered`): they are cancelled instead, so the number stays in the series. The delete button is hidden for them; the route answers 409 with the reason. Drafts without a number, quotations and proposals still delete freely. Existing numbered drafts keep their numbers and can be cancelled but not deleted.
- **Existing data** is untouched: nothing is renumbered, no migration. Old gaps stay as history in GSTR-1 Table 13; no new ones come from drafts. A saved issued document that has no number (very old data) gets one the next time it is saved.
- **The year in the number** still comes from the day it is given: now the day it is marked Sent (before: the first save).
- **Screens:** drafts say "No number yet: it gets one when you mark it Sent"; Settings → Document numbers explains when each kind is numbered.
- **Tests:** 12 new tests plus 2 in scheduled sends. Eleven older tests encoded numbering at first save and were rewritten to the new rule (those that deleted a numbered invoice now check the database cascade directly, because the app refuses that delete).
- **Not verified here:** real clicking in a browser, and a real scheduled send in production.

## Expenses and "money in and out" (migration 0033)

Design: `docs/design-expenses.md`. Built with the recommended answers: cash-basis profit line with billed beside it, an optional typed "GST included" box per expense, bill photos left for a later step.

- **One new table, `expenses`** (workspace, date, amount, GST part, category, vendor, vendor GSTIN, bill number, paid by, note, optional client, created by). Amounts are whole paise in `bigint`. The GST part is typed from the bill and only checked (never more than the amount), never calculated. A client link clears (not cascades) when the client is deleted. Migration 0033 is purely additive.
- **Rules in one place** (`src/lib/expenses/schemas.ts`): rupees only; amount above zero; date real, not before 2000, not more than one day ahead (time zones); fixed category list; vendor GSTIN checked with the existing GSTIN check; the server checks every field again and the client id must belong to the same workspace.
- **Every query filters by workspace.** Another workspace's expense or client is "not found". Per-workspace cap of 20,000 expenses.
- **Expenses page** (`/expenses`): month and financial-year presets, date range, category and client filters; totals are summed in the database so they never depend on the 500-row page cap; CSV download (5,000-row cap, formula-safe text). Add and edit form at `/expenses/new` and `/expenses/[id]`; delete is allowed (it is the owner's own note, unlike a numbered invoice) and leaves an activity-log line.
- **Money in and out** (`/reports/profit`, CSV `/api/reports/profit`): Received (real payment rows by the day received) less Spent (expenses by their date) = Kept, cash basis. Billed (the GST register's total) is shown beside it for comparison. A payment on a foreign-currency invoice counts in rupees at that invoice's own rate; one with no usable rate is listed as "not counted", never guessed. The GST position (tax charged less the GST typed on expenses) is labelled for the accountant, not a return.
- **Navigation:** Expenses is in the desktop sidebar only. The phone tab bar already holds seven tabs, so on phones it is reached from the Overview "Spent in <month>" card and the Invoices page (`desktopOnly` flag in `nav-items.ts`). `/expenses/*` is covered by the sign-in guard in `proxy.ts`.
- **Account export** now includes expenses (amounts as strings, no workspace id).
- **Not built:** bill photos, recurring expenses, vendor list, bank import, foreign-currency expenses, per-client profit, input-credit eligibility rules, GSTR-3B.
- **Tests:** 32 new (rules, exact paise totals, period edges, isolation between workspaces, client link, export, profit with payments and foreign rates, drafts, CSV safety, routes, screens).
- **Not verified here:** real clicking in a browser, and the phone layout on a real device.

## Team members and roles (migration 0034)

Design: `docs/design-team-roles.md`. Built with the recommended answers: four roles (owner, admin, member, read-only accountant), everyone sees the whole workspace's data, a cap of 5 people with no new price, no ownership transfer yet.

- **One permission table** (`src/lib/auth/permissions.ts`): actions `view`, `write`, `delete`, `automation`, `settings`, `activity`, `team`, plus owner-only `gateway`, `digest`, `billing`, `data_export`. Member = view + write. Accountant = view only. Admin = everything except the owner-only four. Anything unexpected (no role, unknown role or action) is a "no".
- **Session now carries the role in the selected workspace** (`session.ts`). A cookie `qc_ws` picks the workspace, but it is never trusted: every request re-reads membership from the database, so a forged value does nothing and a removed person loses access on their next request. With no valid cookie: the workspace they own, then the oldest.
- **Every API route names its permission** (`denyUnless(session, "...")`, 45 route files plus the shared PDF handler). A test walks every `route.ts` and fails if a route reads the session without naming a permission; the few that are open on purpose are listed in the test with a reason (webhooks, cron, share links, the "peek only" view counters, the two workspace-less team routes), and the list is checked for stale entries.
- **Invitations** (new table `workspace_invites`, migration 0034, additive): the link secret is 32 random bytes, only its SHA-256 hash is stored, single use, 7 days, cancellable, a newer invite to the same address replaces the older. Unknown, expired, used and cancelled links all look the same ("not valid"). Acceptance needs a signed-in person whose (already verified) email equals the invited one, and uses the link up in the same transaction as the membership, so two accepts add exactly one membership. Ten tries in five minutes per person, then 429. The cap counts waiting invitations as seats.
- **Roles, removing, leaving:** nobody changes their own role or the owner's; the owner role is never handed out; an admin can only manage members and accountants and can only hand out those two roles; the last owner cannot be removed. A member can leave; the owner cannot. All inside a transaction that locks the workspace row.
- **An owner with teammates cannot delete the account** (`auth.ts`), because that would wipe the team's data. A member deleting their own account removes only their membership.
- **Screens:** Settings shows each role only what it may use; a new Team section (members, roles, invitations, leave); a workspace switcher in the top bar when someone belongs to more than one; `/join/<token>` public invitation page; "Not available for your role" pages; document, expense and client forms lock (disabled fieldset, no Save) for view-only roles but keep Download PDF; delete buttons hide without the delete permission; the accountant's menu hides Proposals and Templates; teammates are not shown the trial or plan banners. Expenses stay desktop-sidebar-only.
- **Account export** now lists the team.
- **Known limits (in the design note too):** an accountant cannot open proposals or see an invoice's payment list (the Money in and out and GST reports cover the figures); a new person must confirm their email and then open the invitation link again; the invitation email needs a verified sender domain to reach real inboxes; no ownership transfer, no per-seat price.
- **Tests:** 64 new (the permission table, the route-coverage test, 18 routes by 4 roles, invitations, acceptance, concurrency, roles, removal, switching, cookie handling, numbering by teammates in parallel, export, screens). Full suite 67 files / 857 tests.
- **Not verified here:** real clicking in a browser, the invitation email arriving, and the screens on a real phone.

## E-invoicing (IRN), by-hand route (migration 0035, additive)
- **Who it is for:** only businesses above about Rs 5 crore of yearly turnover (the figure is from secondary sources; an accountant must confirm it). So it is **off by default** behind a Settings switch (`business_profiles.einvoice_enabled`), and nothing else in the app changes for everyone else.
- **No provider needed.** The app builds the e-invoice file (schema version 1.1, field names and rules from the government sandbox documentation), the owner uploads it on the portal's bulk upload, and pastes back the IRN, acknowledgement number and date, and signed QR. The app does not call the portal.
- **Every figure from the money engine.** Line-level tax is the engine's tax for each rate, shared across that rate's lines to the exact paisa (largest-remainder), so the lines always add up to the invoice totals. A test builds 400 random invoices (mixed rates, discounts, intra and inter-state) and checks the sums to the paisa, plus each line's tax within 8 paise of its own rate.
- **A pasted IRN is checked, not trusted:** it must equal the SHA-256 of the seller GSTIN + financial year + document type (INV or CRN) + document number (the rule on the portal's own documentation page). The signed QR's facts (IRN, document number, total) must match when present. We cannot verify the portal's signature itself.
- **Locked once an IRN exists** (`einvoice_records`, one row per document, unique per workspace and IRN): edits refused with 409, and the document cannot be cancelled while the IRN is live. Cancelling is recorded after the owner cancels on the portal, only within 24 hours of the acknowledgement (the portal's rule). A cancelled IRN can never be reissued for the same number (portal rule), so the document stays locked and is cancelled.
- **Supported:** rupee invoices and credit notes to a buyer with a GSTIN, CGST + SGST or IGST. **Not supported, said on the page:** exports and SEZ, reverse charge, B2C QR codes, debit notes, sending by API, many invoices in one file. A client with no GSTIN gets a "no IRN needed" note, not a list of problems.
- **Also built:** a check list of what is missing (GSTIN, address, PIN, city, HSN/SAC, unit for goods, number rules, date not before 1 Apr 2025), a "Needs IRN" / "IRN" badge on the lists, a warning when an invoice is over 25 days old without an IRN, the IRN + QR block on the PDF (live IRNs only, also on the shared and emailed PDFs), and the IRN records in "Download your data". Permissions reuse the table: view downloads the file, write records, settings switches it on.
- **To confirm against a real portal answer (an accountant's client can supply one):** that the bulk upload takes a list holding one object (we send a list), the exact fields of the signed QR payload (we only cross-check keys that are present), and the state, unit and HSN master lists.
- **Not verified here:** a real upload to the portal, real clicking in a browser, and the screens on a real phone.

## Recurring expenses, bill photos and "billed as" (migration 0036, additive)

Design: `docs/design-expenses-more.md`. Built with the recommended answers.

- **Recurring expenses never add anything by themselves.** A schedule (`recurring_expenses`: the expense fields plus monthly, quarterly or yearly, a first date and an optional last date) holds `next_due_date`, the oldest date not yet handled. The Expenses page lists what is due ("N repeating expenses are due"); **Add** makes a real expense for that date (the amount and GST can be changed first, and everything is re-checked like any expense), **Skip** drops it. Nothing counts in profit until Add. There is no daily job: due dates are worked out when the page opens.
- **In order, once.** Add and Skip act only on the oldest due date of a schedule. The schedule row is locked and the date must still be the current one, so a double tap, two tabs or two people make one expense (a second tap gets 409 "already handled"); a unique index on (schedule, due date) backs it up. Up to 12 due dates are listed per schedule at a time; missed months are never collapsed. Dates are counted from the first date (31 Jan, 28 Feb, 31 Mar). Changing a schedule never brings back handled dates (the pointer stays, or jumps forward to the new start). Deleting a schedule keeps the expenses it made (link cleared). A schedule can be paused; one past its last date shows "Finished". Limit of 50 schedules a workspace. Managed at `/expenses/recurring` (write to add or change, delete to remove; read-only roles see the list).
- **Bills** are stored in the database like the logo, in their own table (`expense_bills`, one per expense) so lists never load image bytes. JPEG, PNG or PDF, **1 MB** each, **100 MB** per workspace (the quota check runs inside a transaction that locks the workspace, and a replacement frees the old file's space first). The type is read from the first bytes (SVG, HTML renamed .jpg, WebP and the like are refused). Served by `GET /api/expenses/<id>/bill` for anyone who may view: private, no-store, nosniff; **a PDF is always an attachment** (never rendered in our pages), a photo may show inline. Upload needs write, removal needs delete; 30 uploads an hour per person. Another workspace's expense is "not found" for every bill action. Deleting the expense deletes its bill. A big phone photo is shrunk in the browser (longest side 1600 px, JPEG) before upload; if that fails the original is sent and the server limit decides.
- **"Billed as"**: two optional fields on an expense (`original_currency`, `original_minor`): what the bill said in USD, EUR and so on. Typed, never converted, never added to any total; the rupee amount stays the truth (it is what left the bank). Both or neither; not rupees; the amount follows that currency's decimals. Shown on the expense, the list and the CSV (a new last column "Billed as").
- **Account export** now lists bills (name, type, size, never the bytes), repeating expenses and the "billed as" fields. Audit entries: `expense.bill`, `expense.bill_remove`, `expense.recurring_*`.
- **Not built:** reading bills with AI, several bills per expense, a bill on a repeating expense (attach it to each expense), foreign-currency totals.
- **Tests:** 34 new (bill rules at the 1 MB edge, fake files, quota and replacement, isolation, cascade, due lists, Add idempotent under three simultaneous taps, in-order rules, end date, pattern changes, 50-schedule cap, all routes by role, export, CSV, screens). Full suite 71 files / 979 tests.
- **Not verified here:** a real phone camera upload and the in-browser shrink, a PDF opened from a real download, the storage used on the real Neon plan, real clicking.

## Server pages must not call helpers exported from "use client" files (no migration)

Found in the live check after the expenses extras: **New expense** and every **client page** showed a loading skeleton and never the form. Cause: a server page called `emptyExpense()` (and the client page `planToText()`) exported from a "use client" file. On the server such an import is only a reference, and calling it throws at request time. Tests that render components directly, and the build, cannot see it. Both bugs were already live before the expenses extras (New expense since expenses shipped, the client page since the per-client reminder plan).
- **Fix:** the helpers and starting values moved to plain modules (`lib/expenses/form-values.ts`, `lib/clients/form-values.ts`, `lib/email/reminder-plan-text.ts`); client files import them from there.
- **Guard:** `src/lib/server-client-boundary.test.ts` scans the source and fails if any non-client file imports a non-component export (a function, constant or helper) from a "use client" file. It also tests itself on sample code. Rule for new code: a "use client" file exports components only; anything a server page also needs lives in `src/lib`.
- **A live signal to remember:** in the page HTML, `$RX("B:3",...)` means the server render of that section threw. A status of 200 does not mean the page works.
