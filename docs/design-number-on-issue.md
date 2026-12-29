# Design note: number invoices only when they are issued (proposal, nothing built yet)

Status: approved by the owner (recommended answers: invoices and credit notes only; payments and credit notes need an issued invoice; numbered documents cannot be deleted); built on branch `feature/number-on-issue`. Change while building: cancelling a draft invoice does not use up a number (it was never issued), so section 3.1 numbers only on Sent or Paid.

## 1. The problem today (read from the code)

- A document gets its number the first time it is **saved as a draft** (`createDocument` calls `nextNumber`). Documents are numbered from one counter per workspace, type and year, and a number is never reused.
- So a draft that is later thrown away (deleted, or abandoned) leaves a **hole** in the invoice series: INV-2026-0004 is missing. Indian GST expects a consecutive series, and a missing number has to be explained to an accountant or an officer.
- GSTR-1 Table 13 already lists these holes ("numbers missing from the series") as something to check. Part of what it flags is simply drafts that never became invoices.
- A client can never see a draft: sharing and emailing already refuse drafts ("Mark it as Sent first"). So the client-facing number is only needed once a document is issued.

## 2. What the number should mean

**A number is given at the moment a document is issued (leaves Draft), and from then on it never changes, is never removed and is never reused.** Drafts have no number. The series then contains only real, issued documents, and a hole can only come from deleting an issued document, which we also stop (section 3.4).

## 3. Proposal

### 3.1 Where the number is given
One server function, `ensureNumber`, used by every path that takes a document out of Draft:
- marking it Sent (or Paid, or Cancelled) from the status control (`setDocumentStatus`);
- a scheduled send, which flips the document to Sent just before emailing (`scheduled-send.ts`);
- a payment or credit note that settles a draft invoice (`reconcileInvoice` moves Draft to Paid or Cancelled);
- saving an edit to a document that is already issued but has no number (old data).

It runs inside the same database transaction as the status change, so either both happen or neither. Moving an issued document **back to Draft keeps its number** (it was issued once; the number stays attached).

### 3.2 What the owner sees
- A draft invoice or credit note shows "No number yet, it gets one when you mark it Sent" instead of "Not numbered yet" (wording only; the page already copes with a missing number because older data had none).
- Saving a draft no longer shows a number; marking it Sent does, on the document page and in the lists.
- The PDF of a draft shows no number (the PDF already omits a missing one).
- The "Created from quotation" note and the credit-note flow are reworded accordingly.

### 3.3 Series full (financial-year style)
Today the "9,999 numbers used up" error appears when saving a draft. It will appear when marking Sent instead, with the same message. The status control, a scheduled send and a payment on a draft all handle it (a scheduled send fails with a note and leaves the document a draft, as it does for any other failure).

### 3.4 Issued numbers cannot be deleted (recommended)
Today any document can be deleted, including an issued invoice, which creates exactly the hole we are removing. Proposal: **an invoice or credit note that has a number cannot be deleted; it can be Cancelled** (status "void"), which keeps the number in the series and lists it as cancelled in GSTR-1 Table 13, the right treatment under GST. Drafts without a number delete freely. Quotations and proposals are not affected.

### 3.5 Existing data (no migration, nothing renumbered)
- Documents that already have numbers keep them, including drafts that already have one. Nothing is renumbered, because a number may already be on an emailed PDF or in a client's records.
- The existing holes in the series stay as history, and Table 13 keeps listing them. Going forward, no new ones appear from drafts. (A numbered draft that is not wanted can be Cancelled rather than deleted, so it is accounted for.)
- The database column is already optional and the unique index only compares real numbers, so **no migration** is needed.

### 3.5b The year in the number
Unchanged: the year (or financial year) in a number comes from the day it is given. Before, that was the day of the first save; now it is the day it is marked Sent. An invoice dated 31 March but marked Sent on 2 April would get the new financial year's series, exactly as an invoice first saved on 2 April would have today. The invoice date printed on the document is separate and stays as the owner set it.

## 4. What it touches

| Area | Change |
| --- | --- |
| `src/lib/documents/numbers.ts` | `ensureNumber(tx, workspaceId, id)`: gives a number only if the document has none and is a numbered type |
| `src/lib/documents/repo.ts` | `createDocument` stops numbering invoices and credit notes; `updateDocument` numbers only if the document is already issued; `setDocumentStatus` numbers when leaving Draft and can report "series full"; `deleteDocument` refuses numbered invoices and credit notes |
| `src/lib/payments/settle.ts`, `payments/repo.ts` | number when a payment or credit note moves a draft invoice out of Draft |
| `src/lib/email/scheduled-send.ts` | handle "series full" when it flips to Sent |
| `src/app/api/documents/[id]/status/route.ts`, `[id]/route.ts` | friendly errors (series full, cannot delete a numbered document) |
| Pages and UI text | draft wording on the invoice and credit-note pages, the lists, the save control, the new-invoice note; the delete button hidden for numbered documents with a "Cancel it instead" hint |
| Tests | draft has no number; marking Sent gives the next number; two documents issued in a different order get numbers in that order; back to Draft keeps the number; numbering is atomic and never reused after a failed flip; payment on a draft invoice; scheduled send; series full; delete refused for numbered, allowed for drafts and quotations; GSTR-1 shows no gap from a discarded draft; old numbered drafts unchanged |

No new environment variable. Nothing for you to run.

## 5. Not in this version
- Renumbering existing documents, or filling existing gaps.
- Choosing a custom prefix or starting number (a separate feature; today numbers are QT, INV, CN, RCT).
- Payment receipt numbers (RCT) are unchanged: they are created when a payment is recorded, which is already the moment they are issued.

## 6. Risks and how they are handled
- **Two documents marked Sent at the same moment:** the counter is an atomic database upsert inside the status change's transaction, so numbers stay unique and in order.
- **A failed send after the flip:** the scheduled send flips to Sent, then emails; if the email fails it flips back to Draft. The number given stays with the document (never removed or reused), so a retry reuses it rather than burning another.
- **Old code paths that assume a number exists:** the app already handles a missing number everywhere (older data had none); the tests walk the lists, PDFs, shares, emails, credit notes and GSTR-1 with an unnumbered draft.
- **Cannot be fully tested here:** real clicking in a browser and a real scheduled send in production are not verified; the logic is tested against an in-memory Postgres with the real migrations.

## 7. Questions for you
1. **Quotations:** number only invoices and credit notes at issue (recommended: quotations are not tax documents and owners like to quote a number straight away), or quotations too?
2. **Payments and credit notes on a draft invoice:** today you can record a payment on a draft, which silently makes it Paid. Recommended: ask the owner to mark the invoice Sent first ("Mark it as Sent first"), the same rule as emailing and sharing. Or keep allowing it and issue the number at that moment?
3. **Deleting numbered invoices and credit notes:** block it and offer Cancel instead (recommended), or keep allowing delete?
