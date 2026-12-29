# Design: GSTR-1 preparation and export (approved and built, no migration)

## What it is, and what it is not
A page that turns the issued invoices and credit notes for a month or a quarter into the tables of Form GSTR-1, checks them for problems, and lets the owner or their accountant download each table. It is **working data for filing, not filing**: QuoteCraft never talks to the GST portal, never files, and the page says so. An accountant should look at it before anything is filed.

## Today
- `src/lib/reports/gst-register.ts` already produces the sales register: every issued invoice and credit note in a date range, taxable value, CGST, SGST, IGST and total, grouped by rate, from the same money engine as the PDFs. Credit notes count as negatives. Rupee invoices only. Cancelled invoices appear only when a credit note exists against them. CSV download exists.
- Each document saves: tax mode (none, CGST+SGST, IGST), a GST rate per line, an optional HSN/SAC code (4, 6 or 8 digits) per line, the client's saved GSTIN and state, and the seller's GSTIN and state.
- Not saved: a unit of measure for each line, a place of supply field (it is implied), reverse charge, exports, SEZ or deemed supplies.

## The honest constraint: the file format
- GSTN does not publish an official JSON schema for the GST Offline Tool upload. Public descriptions are reverse-engineered, and the portal changes field rules between tool versions (for example Table 12 HSN and Table 13 documents issued became mandatory during 2025). I cannot test a file against the real portal from here.
- A wrongly built file usually fails portal validation, which is safe. A file that passes validation but carries a wrong classification is the dangerous case.
- **Proposal: version 1 does not produce the portal JSON.** It produces, per table, a screen view and a CSV in the portal's column order, which an accountant can paste into the Offline Tool's Excel sheets or key in. A JSON export is a possible version 2 once you or your accountant can test an upload and send back the portal's validation messages. (Question 1 below.)

## Tables in version 1
| GSTR-1 table | What goes in it | How it is decided |
|---|---|---|
| 4A B2B | Invoices to buyers with a GSTIN | Invoice number, date, value, place of supply, per-rate taxable value and tax |
| 5 B2CL | Inter-state invoices to unregistered buyers above the large-invoice limit | Limit kept as one named setting, to confirm with the accountant |
| 7 B2CS | All other unregistered buyers | Summed by place of supply and rate |
| 9B CDNR / CDNUR | Credit notes to registered buyers / to unregistered buyers where required | Credit notes against small unregistered sales are netted in Table 7 instead |
| 12 HSN summary | HSN or SAC, description, unit, quantity, taxable value, tax | Built from the saved lines |
| 13 Documents issued | Number series ranges, how many issued, how many cancelled | See the gap problem below |

Left out of version 1, and listed on the page so nothing is silently missing: exports and SEZ supplies (Tables 6A, 6B), nil-rated, exempt and non-GST supplies (Table 8), reverse charge, e-commerce supplies (14, 15), advances (11), amendments (9A, 9C, 10), invoices in other currencies (counted, not listed).

## Rules the build will follow
1. **Every figure comes from the saved invoices through the same money engine.** Table totals are sums of per-invoice, per-rate figures, never recomputed at the summary level, so they always agree with the PDFs to the paisa.
2. **Which documents count:** exactly the register's rules (issued invoices by invoice date, issued credit notes by their own date, cancelled invoices only with a credit note). Period is a month or a quarter (for quarterly filers).
3. **Place of supply:** CGST+SGST invoices use the seller's state. IGST invoices use the buyer's state from the client's GSTIN, else the client's saved state. If neither exists the invoice is listed under "needs attention", never guessed.
4. **Buyer type:** has a saved, valid GSTIN means B2B; otherwise unregistered.
5. **Readiness check shown first**, listing each problem with the document and what to fix: seller GSTIN or state missing; buyer GSTIN state does not match the place of supply; invoice to a registered buyer with no saved client; IGST invoice with no buyer state; line with no HSN or SAC; goods line with no unit; unreadable saved lines; documents in other currencies.
6. **Numbers:** invoice numbers must be at most 16 characters and use only letters, digits, `-` and `/`; the new financial-year format already does. Old or unusual numbers are flagged.

## The numbering-gap problem (Table 13)
Numbers are handed out when a document is first saved, including drafts. A draft that is deleted, or a quotation that never became an invoice, leaves a gap in the sequence. Table 13 asks for the range, the count issued and the count cancelled, so unexplained gaps would have to be explained to the department. Version 1 shows the used range, the issued count, the cancelled count, and **lists every gap** for the accountant. Changing the product to hand out an invoice number only when it is issued (Sent) would remove the gap problem but is a separate, larger decision. (Question 2.)

## Units of measure
Table 12 needs a unit (UQC) for goods; services use "NA". The product does not store a unit per line. Version 1 treats HSN codes starting with 99 as services (UQC "NA"), and flags goods lines as missing a unit instead of inventing one. Adding an optional unit box to lines is a small follow-up. (Question 3.)

## Where it lives
- Page `/reports/gstr1` (month or quarter picker, readiness check, one section per table, plain "this is not a filed return" note).
- CSV per table: `/api/reports/gstr1?table=b2b&from=...&to=...` (same limits and activity-log entry as the register export).
- New code: `src/lib/reports/gstr1.ts` (pure grouping and checks on top of the register's per-document figures) and the page. **No database change.** The register code gets a small export of its per-document, per-rate figures.

## Tests to write
Each table from sample invoices with known answers, including multi-rate invoices, discounts, credit notes, mixed intra and inter-state, a buyer with and without GSTIN, the large-invoice limit edge, quarter boundaries, cancelled invoices with and without credit notes; totals equal the register's totals; each readiness problem is reported and a clean month reports none; Table 13 ranges and gaps; CSV columns, plain-rupee amounts and formula-safe text; workspace isolation; static-render checks at 320, 375 and 1280 px.

## What I will and will not claim
Tested against sample data and the existing money engine. Never tested against the real GST portal or Offline Tool. The page and the docs will say an accountant should review before filing, and the large-invoice limit and table rules will be listed as items to confirm with them.

## Questions for the owner
1. Version 1 without the portal JSON (tables and CSVs only, JSON later once someone can test an upload): agree?
2. Table 13: show the gaps for the accountant now (proposed), and decide separately whether to number invoices only when issued?
3. Units: flag goods lines that have no unit now (proposed), and add an optional unit box to lines as a later small step?

## Update after building
- Owner approved the proposals: no portal JSON in version 1, gaps listed for the accountant, goods lines without a unit flagged.
- The large-invoice limit (Table 5) was confirmed from the GST portal's user guide and Tally's help as Rs 1,00,000 for periods from August 2024 (Rs 2,50,000 before). It is the named constant `B2CL_LIMIT_MINOR`; still confirm with an accountant.

## Follow-up (2026-12): the portal JSON file is still NOT built
The question came up again. Recommendation: do not build it from descriptions. The two reasons above have not changed: no official published schema that this project can test against, and a wrong file would look right to an accountant and could be uploaded. The CSV tables stay.
What would change this: a real JSON file exported from the GST Offline Tool or portal for the same period (from the owner's accountant, GST numbers may be blanked), plus the tool version. With a real sample I could build the writer to match it field by field, add a test that compares the structure with the sample, and still label it "check on the portal before filing". Until then: no.
