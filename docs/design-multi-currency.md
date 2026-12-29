# Design note: multi-currency documents (proposal, nothing built yet)

Status: approved by the owner on 2026-12-29 with option B (owner-entered rate) and a default currency per client (migration 0032); built on branch `feature/multi-currency`. Correction made while building: sent documents are still editable in QuoteCraft (status is separate from content), so "locked once Sent" needed its own server rule. See section 3.1.

## 1. Where we are today (read from the code)

- The server already accepts four currencies on a document (`INR`, `USD`, `EUR`, `GBP`: `quoteFormSchema` in `src/lib/documents/schemas.ts`). The money engine handles any ISO currency (minor digits come from the platform's own data: INR 2, JPY 0).
- **The screen is INR only.** `quotation-builder.tsx` has `const CURRENCY = "INR"` and no picker, and its totals are formatted with it. A saved USD document (possible only through the API) would show rupee signs in the editor.
- Already currency-aware, so they need little or no change: unpaid-invoices list, client statements (one currency per statement), the combined reminder email, the daily digest, the client portal totals, credit notes (must match the invoice's currency), payments (parsed in the invoice's currency), the dashboard (counts rupee totals separately and says how many documents are in other currencies).
- Rupee-only on purpose, and stays so: Pay now (Razorpay, INR), the UPI QR, "amount in words" (rupees and paise), GST register, GSTR-1 (other-currency documents are skipped and counted), the "Received in <month>" card, and QuoteCraft's own subscription.
- Money formatting uses the Indian digit grouping for every currency (`formatMoney` defaults to `en-IN`), so $1,234,567.00 would print as $12,34,567.00, which a US or UK client will misread.

## 2. The rule that does not change

Every price, tax and total is worked out by the backend money engine in whole minor units. No AI, and **no live exchange rates**: we do not fetch or guess a rate. Currencies are never added together.

## 3. Proposal

### 3.1 Pick the currency on the document (no migration)
A "Currency" dropdown on the quotation, invoice and credit note form. The currency is already part of the saved document, so this needs no database change. Rules:
- It can be changed on a draft, but only while nothing depends on it. The server refuses a change once the document has been sent, or has a payment, an online payment, a client payment notice, a client reply or a credit note ("Make a new document in the other currency instead"). The form also disables the box for a sent document.
- A credit note always uses its invoice's currency (already enforced; the dropdown is read-only there).
- Converting a quotation to an invoice, duplicating, templates and repeating invoices carry the currency along (they copy the form).
- Changing the currency re-parses the typed prices in the new currency's decimals (JPY has none): a price with too many decimals shows the normal "at most N decimal places" message instead of rounding silently.
- The unit price, discount amount, totals, PDF, shared page and emails all show the chosen currency. Digit grouping follows the currency: `INR` keeps `en-IN`; USD `en-US`; GBP `en-GB`; EUR `en-IE` (no odd grouping). One small function picks the locale, so every screen stays consistent.

### 3.2 Which currencies
Start with a short fixed list that covers where Indian freelancers actually invoice: INR, USD, EUR, GBP, AED, AUD, CAD, SGD. (JPY and similar zero-decimal currencies work in the engine but are left out of the list to keep the first version simple.) Adding one later is a one-line change.

### 3.3 Default currency per client (migration 0032, one nullable column)
`clients.currency` (nullable, blank = INR). New documents for that client start in its currency, so the owner picks it once. Shown on the client form as "Usually invoiced in". Existing clients stay blank, so nothing changes for them.

### 3.4 Tax on a foreign-currency invoice
GST does not behave like a domestic sale. For services sold to a client abroad (an export), the owner either supplies under a Letter of Undertaking (LUT) with no GST, or pays IGST and claims a refund. Proposal:
- A foreign-currency document defaults its tax to **No GST**, and the form shows a short, neutral note ("Exports are usually supplied without GST under a LUT; confirm with your accountant").
- A new optional line of text on the document, "Tax note", printed under the totals, with a one-tap fill: "Supply meant for export under LUT without payment of IGST." The owner can edit or clear it. It is plain text and never affects amounts.
- IGST at a rate remains available (the owner may choose to pay and claim a refund).
- We do **not** try to decide what is legally right for a case. The accountant review item in the roadmap covers this.

### 3.5 INR value for the books (needs your decision, see question 2)
GST law wants the rupee value of an export invoice on the invoice date. Options:
- **A. Not in v1.** Foreign documents stay as they are; the GST register and GSTR-1 keep skipping them and say how many were skipped (today's behaviour).
- **B. Owner-entered rate per document.** An optional "Rate used: 1 USD = ₹__" box (and its date) on the document. The backend multiplies it exactly in whole paise (rate with up to 4 decimals, rounded half-up once on the total). The rupee value is printed on the PDF as "Value in INR at the rate you entered" and is the basis for a later Table 6A (exports) in GSTR-1. The rate is the owner's input, labelled as such; we never present it as an official rate.

### 3.6 Getting paid in another currency
- Pay now and the UPI QR stay rupee-only; a foreign invoice shows neither (already the behaviour: `not_open`/`currency` guards). The page tells the client how to pay instead: the business's **payment details** text (already printed on PDFs). We add a hint on Settings: "For foreign clients include your bank name, SWIFT/BIC and IBAN or account number."
- The owner records payments by hand in the invoice's currency, as today. Client "I have paid" notices already carry the document's currency.
- Bank charges and exchange gains: out of scope. If a client's bank sends less, the owner records the amount received and the balance stays open (or they issue a credit note), as for any short payment.

### 3.7 Reports
- Dashboard cards, unpaid list, statements, portal, digest: per-currency buckets already. The dashboard "Quoted" style rupee cards keep counting INR only and show how many documents are in other currencies (existing wording); we add one line per other currency on the unpaid-invoices card only if it stays readable at 320px.
- No "total in rupees" across currencies anywhere unless 3.5-B is chosen, and then only for documents that carry an owner-entered rate, labelled "at your entered rates".
- "Amount in words" stays rupee-only; foreign documents simply omit it.

## 4. What it touches

| Area | Change |
| --- | --- |
| `src/lib/quotation/currencies.ts` (new) | the list, symbol/locale helper, `isCurrency` |
| `src/lib/documents/schemas.ts` | currency enum uses the list; optional `taxNote` (≤ 200 chars); optional `fxRate` and `fxDate` if 3.5-B |
| `src/lib/money/money.ts` | `formatMoney` picks the locale from the currency when none is passed |
| `quotation-builder.tsx` | currency dropdown, totals use the form's currency, tax defaults, tax note box |
| PDF, shared page, emails | print the tax note; use the currency's grouping |
| `clients` table + form + API | `currency` column (migration 0032) |
| Tests | form with each currency, zero-decimal handling, locale grouping, status lock, credit note match, convert/duplicate/template carry-over, GSTR-1/register still skip and count foreign documents, client default, 320px render |

Nothing about subscriptions, share links, the cron job or reminders changes.

## 5. Not in this version
Live or historical exchange-rate feeds; GSTR-1 Table 6A and LUT bookkeeping (follow-up after 3.5-B); foreign card or PayPal/Stripe payments; two currencies on one document; automatic conversion of existing documents; bank-charge and forex-gain accounting; multi-currency in QuoteCraft's own billing.

## 6. Risks and how they are handled
- **A rate typed wrongly** gives a wrong rupee value. It is the owner's number, labelled as theirs, shown next to the total in both currencies so a slip is visible.
- **Wrong tax for an export** is the owner's and accountant's call; we default to No GST, show a neutral note, and never claim legal advice.
- **Currency switched after typing prices:** the prices are kept as typed and re-validated against the new currency, never converted.
- **Locale grouping** only changes how a number is displayed; stored values are whole minor units and unchanged.
- **Old documents** keep working: they already carry `INR` (the form always saved it).

## 7. Questions for you
1. **Currency list:** is INR, USD, EUR, GBP, AED, AUD, CAD, SGD right, or do you want others (or a longer list)?
2. **INR value:** option A (skip in v1) or B (owner-entered rate per document, printed on the PDF)? I recommend B, because without it an export invoice has no rupee value anywhere.
3. **Client default currency** (small migration 0032): yes, or pick the currency on each document only?
