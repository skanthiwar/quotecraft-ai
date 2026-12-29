# Design note: expenses and a real "money in, money out" view (proposal, nothing built yet)

## 1. What this is for

QuoteCraft knows what a freelancer **bills** and what was **received**. It knows nothing about what they **spend**. So the owner still needs a spreadsheet to answer "how much did I actually keep this month?" and, for GST, "how much input tax credit (ITC) can I claim?". This adds a simple expense book and one honest profit view.

It is **bookkeeping help, not accounting software and not a tax return**. It will not file anything, will not decide what is claimable, and will say so on the page.

## 2. What exists today (read from the code)

- Money engine in `src/lib/money` uses whole minor units (paise) in `bigint`; all totals come from backend code, never AI.
- Payments (`payments` table) record money received per invoice: amount, date, method, note, receipt number. The balance is always derived.
- The GST register (`src/lib/reports/gst-register.ts`) already gives output tax (what the owner charged) per month and per financial year, and `financialYearRange` / `monthRange` / `parseRange` already handle periods.
- Everything is scoped by workspace; documents can be in other currencies (rupee value comes from the owner-entered rate).
- There is no table or page for expenses, no file uploads anywhere in the product, and no storage service.

## 3. Proposal (version 1)

### 3.1 An expense record
One row per bill or payment the owner made. Fields:

| Field | Notes |
| --- | --- |
| Date | the day it was paid or the bill date |
| Amount paid | total in rupees, what left the bank (minor units) |
| GST included | optional, the GST part of that total, typed by the owner from the bill (never calculated or guessed) |
| Category | a short fixed list (Software and tools, Internet and phone, Travel, Rent and office, Contractors and freelancers, Professional fees, Marketing, Equipment, Bank charges, Other); fixed so reports group cleanly |
| Vendor | free text, optional |
| Vendor GSTIN | optional, checked with the same GSTIN check the app already has |
| Bill number | optional, so the owner can find the paper bill |
| Paid by | bank transfer, UPI, cash, card, other (same words as payments) |
| Note | optional |
| Client | optional link, for costs that belong to one client's job (so a job's profit can be shown) |

Rupees only in version 1. A foreign-currency spend is entered by the owner as the rupee amount that left the bank, which is also how it appears in the books. This avoids a second rate system.

### 3.2 Screens
- **Expenses** page in the sidebar and phone menu: list newest first, filter by month, category, client; "Add expense" form (a drawer or page, fits 320px); edit and delete. A row is simple, no approvals, no statuses.
- **Profit view** `/reports/profit` (period picker like the GST register: this month, last month, financial year, custom):
  - **Received** (payments received in the period, from real payment rows, converted to rupees) minus **Spent** (expenses in the period) = **Kept**.
  - Spent split by category, Received split by month.
  - A second, clearly labelled line **Billed in the period** (issued invoices less credit notes) so the owner sees billed vs received, since the two differ.
  - **GST position, simple version:** tax charged on invoices (from the register) minus GST included in expenses (typed) = a rough figure. Labelled "for your accountant, not a return". ITC rules (blocked credits, vendor filing, reversal) are left to the accountant.
  - CSV download, same limits and activity-log entry as the other reports.
- Dashboard: one small "Spent this month" figure next to the existing cards. No chart.
- Per-client "Kept from this client" is a version-2 idea, noted but not built.

### 3.3 Rules the build follows
1. Every figure is added up in backend code with bigint, same as the money engine. Nothing is estimated by AI. The page shows only what the owner entered or what real payments say.
2. Cash view only: "Received" counts payments on their paid-on date, "Spent" counts expenses on their date. No accrual rules, no depreciation. The page says "cash basis".
3. Cancelled or draft invoices never count; only real payment rows count as received.
4. Payments in a foreign currency count at the invoice's own rate (the same rupee value the register uses); a payment on a foreign document with no rate is listed as "not counted: add a rate" instead of being guessed.
5. All queries filter by workspace. Deleting an expense is allowed (it is the owner's own note, unlike a numbered invoice) and leaves an activity-log line.
6. Plan limits: expenses are not metered in version 1 (not a document). One named constant caps a single list page and a CSV at the same row cap the other reports use.

### 3.4 Data
- **One new table** `expenses` (workspace id, date, amount, GST amount, category, vendor, vendor GSTIN, bill number, method, note, optional client id with "set null" on client delete, created by, timestamps) with an index on workspace + date. This needs **one migration (0033)**, which you run with `pnpm db:migrate`; I will generate it and then check it read-only. Nothing existing changes.
- Amount must be positive, GST part cannot exceed the amount, date cannot be more than a day in the future (same guard style as payments).

### 3.5 Receipts and bill photos: left out
Storing a photo or PDF of each bill needs file storage (a new service, size limits, virus and privacy handling, backups). Version 1 keeps a bill-number box instead. If you want attachments later it should be its own milestone.

## 4. What it touches

| Area | Change |
| --- | --- |
| `src/db/schema/expenses.ts` + migration 0033 | the table |
| `src/lib/expenses/` | `schemas.ts` (zod), `repo.ts` (create, update, delete, list, totals by category), `categories.ts` |
| `src/lib/reports/profit.ts` | received (payments in rupees), spent, billed, GST position; CSV |
| `src/app/api/expenses/**`, `api/reports/profit` | routes with session check, workspace scope, rate limit, error messages |
| `src/app/(app)/expenses/**`, `(app)/reports/profit/page.tsx` | pages and form, brand tokens only, tested at 320, 375 and 1280 |
| Sidebar, phone menu, dashboard, reports index | links and the one small card |
| Tests | amounts and GST rule limits; totals by category with exact bigint answers; period boundaries and financial-year edges; payments in foreign currency with and without rate; draft and cancelled invoices excluded; credit notes in "billed"; workspace isolation (another workspace's expenses never appear); client link set null on client delete; CSV text safety (same guard as the other CSVs); layout renders |

## 5. Not in version 1 (listed on the page so nothing is silently missing)
Bill photos, recurring expenses, vendor list and vendor ledger, bank statement import, accrual accounting, depreciation, TDS, ITC eligibility rules and GSTR-3B, foreign-currency expenses with a rate, per-client profit, multi-user approval (that belongs with team roles).

## 6. Questions for the owner (recommended answer first)
1. **Cash basis profit view** (received minus spent) as above, rather than "billed minus spent"? Recommended: cash basis as the main line with billed shown beside it.
2. **GST-included box on each expense** (typed from the bill, feeds the rough GST position)? Recommended: yes, optional.
3. **Bill photos** later as a separate step? Recommended: yes, leave out of this build.

No new environment variable. One migration, which you run.
