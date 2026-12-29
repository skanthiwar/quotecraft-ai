# Design note: recurring expenses, bill photos and foreign-currency bills (approved and built, migration 0036)

Approved with the recommended answers: a "due to add" list (no daily job), bills stored in the database (1 MB each, 100 MB per workspace), and the "billed as" reference on an expense. What was built and what is still to verify is in docs/decision-log.md.

Follow-up to the expenses feature (`docs/design-expenses.md`, migration 0033). Three small additions, one migration (0036, additive).

## 1. Where we are (read from the code)

- `expenses` (src/db/schema/expenses.ts): workspace, date, amount and GST part in whole paise (rupees only), category, vendor, vendor GSTIN, bill number, how paid, note, optional client. One index on (workspace, date). Cap of 20,000 per workspace.
- Profit ("Money in and out") is cash basis: payments received less expenses by their date. An expense is real money that left the bank, so anything that adds an expense by itself changes the profit figure.
- Repeating invoices use a table plus a daily job (`recurring_invoices`, `/api/cron/recurring`) that creates DRAFTS. Nothing is sent or counted until the owner acts.
- The logo is stored in the database (`bytea`, 256 KB cap, type read from the file's first bytes, never from its name). `BLOB_READ_WRITE_TOKEN` is in `.env.example` but nothing uses it.
- Permissions: view reads, write creates and edits, delete deletes (src/lib/auth/permissions.ts). Every query filters by the signed-in workspace.

## 2. Recurring expenses

**What it is for:** rent, software subscriptions, phone and internet: the same amount every month that the owner now types again each time.

**The risk:** an expense counts as money spent. If the app adds one by itself and the bill was actually different (or the subscription was cancelled), the profit figure is wrong and nobody noticed. That would break the rule "never fake numbers".

**Proposal (recommended): a "due to add" list, not automatic adding.**
- A schedule holds the expense details (amount, GST part, category, vendor, how paid, note, client), a frequency (monthly, quarterly, yearly; weekly is not useful for bills), a start date, an optional end date and an on/off switch.
- On the Expenses page, a card "3 recurring expenses are due" lists each due occurrence with its date and amount. One tap on **Add** creates the real expense (the amount can be changed first: bills vary). **Skip** drops that occurrence. Nothing is counted until the owner taps.
- No daily job is needed: what is due is worked out when the page opens, from the schedule's next date. Fewer moving parts and nothing runs unseen.
- Missed months are listed one by one (up to 12 at a time, oldest first) so the owner can add or skip each; they are never collapsed into one.
- Adding the same occurrence twice is impossible: the expense stores which schedule and which due date it came from, with a unique index on that pair.
- Alternative (not recommended): add them automatically each day, like repeating invoices create drafts. It is more convenient but puts unconfirmed numbers into profit.

**Data (migration 0036):**
- New table `recurring_expenses`: id, workspace, the template fields above, `frequency`, `start_date`, `next_due_date`, `end_date`, `active`, `created_by`, `created_at`. Index on (workspace, active, next_due_date). Deleted with the workspace.
- `expenses.recurring_id` (nullable, set null when the schedule is deleted) and `expenses.recurring_for` (the due date), with a unique index on (recurring_id, recurring_for) where recurring_id is not null.
- Dates use the same helper as repeating invoices (`occurrence`: counted from the start date, so a schedule that began on the 31st keeps landing on the last day of short months).

**Rules:** same checks as any expense (`parseExpense`), re-run on Add; permissions: write to add and edit schedules, delete to remove one; accountants see the list but cannot add. Limit of 50 schedules per workspace. The expense list marks an expense that came from a schedule with a small "Recurring" tag.

## 3. Bill photos

**What it is for:** keep the bill or receipt with the expense, so the accountant can see it at filing time.

**Where the file lives (the real decision):**
- **In the database (recommended).** Same way the logo is stored. No new account, no new secret, included in database backups, and access is checked by the same session and workspace rules as everything else. The cost: the database grows, and the Neon plan has a storage limit, so there must be a cap.
- **Vercel Blob.** Cheaper per file and the token variable already exists, but it needs a store created on Vercel by you, files are reached by link, and I have not verified whether private files are supported in the plan used here. A bill is private financial data, so I do not want to guess. Could be moved to later: the attachment table would keep the same shape.

**Proposal:**
- One bill per expense (a second upload replaces the first). JPEG, PNG or PDF, **1 MB at most**, and the type is read from the file's first bytes, never from the file name or the browser's claim (same function style as `sniffLogo`). SVG, WebP, HEIC and anything else are refused.
- On a phone, a large camera photo is shrunk in the browser (longest side 1600 px, JPEG) before upload so it fits and loads quickly. If the shrink fails the original is sent and the server's 1 MB limit decides. PDFs are not changed.
- Stored in a separate table `expense_bills` (expense id unique, workspace, mime, size, bytes, uploaded by, uploaded at), NOT in `expenses`, so the expense list never loads image bytes.
- **Quota:** 100 MB of bills per workspace (a named constant), checked on the server inside the upload; the message says how much is used.
- **Serving:** `GET /api/expenses/<id>/bill` needs `view`, checks the expense belongs to the signed-in workspace, sends the sniffed content type, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`, and `Content-Disposition: attachment` for PDFs. Upload and replace need `write`; remove needs `delete`. Upload route limited per person (30 an hour).
- Deleting an expense deletes its bill (cascade). Deleting the account deletes everything as today. **Download your data** lists bills by expense (name, type, size) but does not include the bytes (the export is a JSON file; the screen says so).
- Screens: an "Attach bill" box on the expense form (camera or file on phones), a small paper-clip mark in the list, and a "View bill" link. View-only roles can open it; they cannot add or remove. Layout checked at 320 px.

**Not built:** reading the bill with AI or OCR (numbers stay typed by the owner), several files per expense, bank-statement import.

## 4. Foreign-currency bills (a small version)

**Today:** expenses are rupees only. That is correct for cash-basis profit: what counts is what left the bank, and the bank debits rupees even for a USD subscription.

**A full multi-currency expense book** (amounts in USD with a rate, gains and losses) is a large change that is not asked for by freelancers, and the GST side (a foreign vendor charges no Indian GST) is for the accountant. **Not recommended.**

**Proposal: keep the rupee amount as the truth and add an optional "Original bill" reference.**
- Two optional fields: `original_currency` (one of the document currency list) and `original_minor` (amount in that currency's minor units). Typed by the owner from the bill, never converted, never added to any total.
- Shown on the expense page ("Billed as USD 24.00") and in the CSV as two extra columns. Profit and the GST position keep using the rupee amount only.
- Checks: both or neither; the amount follows that currency's decimals; the currency cannot be INR (then it is just the amount).
- Migration 0036 adds the two nullable columns to `expenses`.

## 5. Questions for you

1. Recurring expenses: the **"due to add" list** (recommended) or add automatically each day?
2. Bill photos: **in the database, 1 MB each, 100 MB per workspace** (recommended) or Vercel Blob?
3. Foreign bills: the small "Original bill" reference above (recommended), or skip it?

## 6. Tests to write

Schedule dates (31st, leap year, quarterly, end date); due list (missed months, 12 limit, inactive, ended); Add is idempotent (two quick taps create one expense; unique index); Add re-checks the fields; Skip; isolation between workspaces; roles (member adds, accountant cannot); bill: magic-byte check (fake extension, SVG, HTML renamed .jpg, empty, 1 MB and 1 byte over), quota, replace, serve headers, another workspace gets "not found", delete cascade; original-currency rules (both or neither, decimals, INR refused, totals unchanged); account export; CSV; screens (no hard-coded colours; 320 px layout).

## 7. Not verified (will say so when built)

Real phone camera upload and the browser shrink, a bill opened in a real PDF viewer, storage use on the real Neon plan.
