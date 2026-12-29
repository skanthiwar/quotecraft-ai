# Design: financial-year document numbers (approved and built, migration 0030)

## Today
- `src/lib/documents/numbers.ts` `nextNumber()` hands out `PREFIX-<calendar year>-<4 digits>`, e.g. `INV-2026-0007`, for quotations (QT), invoices (INV), credit notes (CN) and payment receipts (RCT). Proposals are not numbered.
- The year is today's date in India when the document is first saved (not the issue date). The counter row is `document_counters (workspace, type, year)`, bumped atomically inside the saving transaction. A unique index on `(workspace, number)` backs it up. Numbers are never reused.
- Indian accountants and GST work in financial years (1 April to 31 March). The GST register already groups by financial year (`financialYearRange`).

## Rules to respect
- GST invoice numbers: at most 16 characters, letters, digits, `-` and `/` only, unique within a financial year. The proposed format fits exactly: `INV-2026-27-0007` is 16 characters.
- Issued numbers are records: they are never renamed or renumbered.

## Proposal
1. **Format:** `INV-2026-27-0007`, `QT-2026-27-0007`, `CN-2026-27-0007`, `RCT-2026-27-0007`. Hyphens, not slashes: slashes break file names and web addresses.
2. **Setting per workspace:** "Numbering: calendar year (INV-2026-0007) or financial year (INV-2026-27-0007)". Stored on `workspaces` (always exists), migration 0030, column `number_style` text, default `financial`. The migration sets every EXISTING workspace to `calendar`, so nothing changes for anyone until they choose. New accounts start on `financial`.
3. **Counters, no clash, no data change:** the existing `year` integer column is reused. Calendar rows keep `2026`. Financial rows use `202627` (start year x 100 + last two digits of the end year). The two series can never collide and old counter rows stay untouched.
4. **Which financial year:** the one that contains today's date in India at first save (same basis as today). On the first save on or after 1 April the series restarts at 0001 automatically. The issue date can still be anything and is not used for the number.
5. **Switching:** applies to NEW documents only. Old numbers never change. Switching back continues the calendar counter. Switching mid-year leaves two number series inside one financial year, which GST filing allows (series are listed by range), but the settings text will say "ask your accountant if unsure". The settings page shows the next number as a preview.
6. **Limit:** 9999 documents per type per financial year keeps invoices and credit notes within 16 characters. Past that, saving an invoice or credit note shows a plain message instead of producing an illegal number. (Quotations and receipts are not GST tax documents, so they may grow to 5 digits.)
7. **Everything that numbers documents follows the setting through `nextNumber`:** manual save, repeating invoices, credit notes, receipts. No other code parses numbers (search is plain text match), so PDFs, emails, share pages and statements need no change.

## Tests to write
Format and the 16-character limit; 31 March / 1 April rollover in India time; calendar vs financial counters independent; switching keeps old numbers and continues each series; existing workspaces default to calendar after migration; new workspace defaults to financial; limit message at 9999; two saves at once never duplicate; receipts and credit notes follow the setting; settings route only lets the owner change it and writes an audit entry.

## Open questions for the owner
- Default for NEW accounts: financial year (proposed) or keep calendar?
- Format with hyphens (proposed) or slashes like `INV/2026-27/0007`?
