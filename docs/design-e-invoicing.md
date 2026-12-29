# Design: e-invoicing (IRN) for larger customers (approved and built, migration 0035)

Approved with the recommended answers: the by-hand route, off by default behind a Settings switch, and the invoice is locked once an IRN is recorded. What was built and what is still to confirm is in docs/decision-log.md.

## Who needs it, and why this is not for everyone
E-invoicing is the government system where a B2B tax invoice is registered on the Invoice Registration Portal (IRP). The portal returns an Invoice Reference Number (IRN, 64 characters), an acknowledgement number and date, and a signed QR code, which must be printed on the invoice.

- It applies to a business whose yearly turnover (added up across all GSTINs under the same PAN) is **above Rs 5 crore** in any year since 2017-18. Most freelancers and small agencies, the people this product is built for, are far below that and are **not** required to do it. A business that is not covered usually cannot register on the portal at all.
- Businesses at **Rs 10 crore and above** must report each invoice within **30 days** of its date.
- Only **B2B** invoices (buyer has a GSTIN) and their credit and debit notes. Sales to people without a GSTIN (B2C) do not get an IRN.
- Rules have changed several times. A recommendation to extend it to reverse-charge self-invoices from 1 January 2027 is reported but I could not confirm it as law. The sources I found are secondary (tax blogs); the official notifications were not read directly. **The numbers above must be confirmed by an accountant against the CBIC notifications before the page says them to a customer.**

Sources used: [XFlowPay](https://www.xflowpay.com/blog/e-invoice-limit), [Gimbooks](https://www.gimbooks.com/blog/5-crore-e-invoice-turnover-rule-2026/), [TaxGuru FAQ](https://taxguru.in/goods-and-service-tax/gst-invoicing-rcm-invoices-1-january-2027-28-faqs.html), [Daily Financial](https://dailyfinancial.in/is-the-%E2%82%B95-crore-e-invoice-limit-scrapped-what-the-57th-gst-council-actually-changed-and-who-must-act/), [Tally help on offline generation](https://help.tallysolutions.com/generate-e-invoice-offline-tallyhelp/), [Masters India on the bulk tool](https://www.mastersindia.co/blog/bulk-upload-in-e-invoicing-offline-tool/).

So the point of this feature is to let the **growing customer** (an agency that crosses the line, or one that sells to large companies that ask for it) keep using QuoteCraft. It must stay out of the way of everyone else.

## Two ways to get an IRN
1. **By hand, no provider.** The portal has a free bulk upload: you give it a JSON file (about 2 MB at most), it returns the IRN for each invoice. No API account is needed.
2. **By API through a provider (a GSP).** The app sends the invoice and gets the IRN back at once. It needs a contract, credentials and a sandbox, and the provider's pricing and rules decide a lot. **No provider exists yet**, which is why this was held back.

## Proposal: version 1 is the by-hand route, with no provider
It is useful on its own, can be tested without a contract, and does not close the door on the API later.

1. **A setting, off by default:** "My business must issue e-invoices". Only when it is on does anything below appear. Everyone else sees no change.
2. **Per issued B2B invoice or credit note, an "E-invoice" panel:**
   - A **check list** of what is missing: seller GSTIN, address, pincode and state; buyer GSTIN, address, pincode and state; an HSN or SAC code and a unit on every line; the invoice date; a number of 16 characters or fewer.
   - **Download e-invoice file (JSON)** in the portal's upload format, built only from saved figures.
   - After the portal gives the IRN, the owner **pastes it back** with the acknowledgement number, acknowledgement date and the signed QR text.
3. **We check what is pasted.** The IRN is by rule a SHA-256 hash of the seller GSTIN, the financial year, the document type and the document number. We compute it and **refuse a pasted IRN that does not match**, so a mistyped or wrong-invoice IRN is caught. (The rule comes from the public description of the IRN; the test must use an IRN from a real portal response, which only an accountant's client can supply.)
4. **The PDF prints the IRN, the acknowledgement details and the QR code** once recorded.
5. **After an IRN is recorded the invoice is locked**: no edits to amounts, parties, lines or dates, because the portal copy would no longer match. A mistake is fixed by cancelling on the portal (allowed only within 24 hours) and recording that here, or by a credit note.
6. **Warnings, not blocks:** an invoice older than 25 days without an IRN is flagged for the 30-day rule; an invoice with no IRN is shown as "Needs IRN" on the list.

Out of version 1, and said so on the page: exports and SEZ supplies, reverse charge, B2C dynamic QR codes, debit notes (we have none), sending to the portal by API, and a bulk download for many invoices at once (one file per invoice first).

## What we already have, and what is missing
- Have: seller and buyer name, GSTIN, address, city, state and pincode; state codes (`src/lib/gst/states.ts`); per-line HSN, unit, rate; the money engine; GST register and GSTR-1 tables built from the same figures; numbers of 16 characters or fewer; locked-after-issue rules for numbered documents.
- Missing and needed: a place to store the IRN record; a setting; the file builder; the IRN check; the QR on the PDF.
- Risk to test hard: the portal checks **line-level** tax adds up to the invoice totals (a Rs 1 tolerance on some values). Our engine rounds tax per rate group. The file builder must split tax across lines so the sums match exactly; a test with discounts and mixed rates is required before anything is shown.

## Data (one migration)
- `business_profiles.einvoice_enabled boolean not null default false`
- New table `einvoice_records`: `id`, `workspace_id` (cascade), `document_id` (unique, cascade), `irn` (64), `ack_no`, `ack_date`, `signed_qr` (text), `status` (`registered` or `cancelled`), `entered_by` (set null), `created_at`, `cancelled_at`.
- Nothing in the existing document rows changes.

## Permissions
No new action. Viewing and downloading the file: `view`. Recording an IRN: `write`. Turning the setting on: `settings`. Accountants can download but not record.

## The honest constraints
- The portal's file format is published by the government's tax-network team and changes between versions; public descriptions differ. **The field names and rules must be taken from the current official schema before any code is written**, not from memory or blog posts. A wrongly built file is usually rejected by the portal (safe); one that passes with a wrong value is the dangerous case.
- The IRN can only be issued by the portal, so **we cannot test the real registration ourselves**: a business that is not covered cannot register. Testing is against sample invoices with known answers plus a real portal response from an accountant's client.
- All figures come from the money engine. Nothing is calculated by AI.
- This is a compliance feature: the page says an accountant should review before relying on it.

## Tests that will exist
Sample invoices (intra-state, inter-state, discount, multi-rate, credit note) with the expected file; line sums equal invoice totals; the IRN hash check with known inputs; refusal of a wrong IRN; locking after an IRN; the setting hides everything when off; roles; the PDF shows the IRN and QR only when recorded; layout at 320 px.

## Later, when a provider exists
A "Send to the portal" button behind the same panel, with the provider's keys stored encrypted like the payment gateway keys, retry and error handling, and automatic cancel. The tables above already hold what it needs.

## Questions for you
1. **Scope of the first version.** Recommended: the by-hand route above (file, paste back, check, PDF, lock), because it needs no provider and can be tested. Alternatives: wait until a provider is chosen and build only the API route, or build only a "Do I need e-invoicing?" helper.
2. **Who sees it.** Recommended: off by default, with a switch in Settings, so small customers never see it.
3. **After an IRN is recorded.** Recommended: lock the invoice completely. Alternative: allow edits with a warning (not recommended, the portal copy would not match).
