# Design: client portal (approved and built, migration 0031)

## What it is
One private link per client, "Your documents from <business>", that lists that client's current quotations, invoices and credit notes in one place: what needs their attention (quotations waiting for an answer, invoices with a balance, overdue ones first) and recent history (paid invoices, accepted quotations). Each row opens the existing document page, where the client already can read, download the PDF, accept or decline, say "I have paid", or Pay now.

## Today
- Every document has its own private link (`share_links`, 43-character token, no account needed, real view counts, on/off, new-link).
- A client statement has its own link (`statement_shares`).
- A client with three invoices and a quotation therefore receives four separate links. There is no single place to look.

## Decision 1: how the client gets in
- **Proposed: a private link, no client accounts.** Same trust model as every link the product already sends (anyone holding it can see what it shows). Fast to build, nothing for the client to remember, no password or sign-in email to go wrong.
- **Not now: client accounts (email code sign-in).** More secure if a link is forwarded, but needs a second kind of user, email delivery that must work every time, and privacy handling for client personal data. It can be added later on top of this design because the portal page does not depend on how the visitor proved who they are.
- **Honest trade-off:** a portal link shows ALL of a client's current documents and balances, more than a single-document link. The owner is told this in plain words next to the button, the link can be turned off or replaced at once, and the default is no portal.

## Decision 2: how a row opens a document (no new access paths)
- The portal does not re-implement document pages or actions. Each row goes to `/portal/<token>/d/<document id>`, which checks that the document belongs to this client in this workspace and is shown on the portal, finds or creates that document's normal share link WITHOUT replacing an existing token (a new `ensureShare`, because `createOrRotateShare` would cut off links already sent), and redirects to `/share/<document token>`.
- So accepting, "I have paid", Pay now, PDFs, rate limits, real view counts and the audit trail all keep working exactly as they do today, and need no changes.
- A link-preview robot that fetches the portal only lists documents; at worst it causes the same document links to be created. Opened counts still come only from a real browser.

## What the page shows
- Business name and logo, "Documents for <client name>".
- Per currency: the total still owed and how many invoices are overdue (read from saved invoices and payments by the same money engine as everywhere else, never recalculated by hand).
- "Needs your attention": quotations that are Sent and not expired; invoices with a balance (overdue first).
- "Recent": paid invoices, accepted or declined quotations, credit notes, from the last 12 months. At most 50 rows in total, with a plain "older documents are not shown" note.
- Never shown: drafts, cancelled documents, proposals (they have their own link), other clients, owner notes, audit data, anything about the owner's account.
- Documents saved with a typed client name but no client record are not included (they cannot be tied to a client safely). The owner panel says so.

## Owner side
- On the client's page: a "Client portal" panel with Make link, Copy link, Copy message with link (fixed polite wording, you send it yourself on WhatsApp or SMS), Preview, Turn off, Make a new link (the old address stops at once), and the real opened count and dates.
- Plain-words warning: "Anyone with this link can see all of this client's current documents and balances. Send it only to them."

## Data (migration 0031)
- New table `client_portals`: id, workspace id, client id (unique, one portal per client), token (unique), active, view count, first and last viewed, created at. Deleting the client deletes the portal. Maximum 100 portals per workspace.
- No change to documents, share links or any other table.

## Safety checklist
- Token: 32 random bytes, only key to the page; page sends `noindex` and `no-store`.
- Every query is scoped by the workspace and client behind the token; a document id in the address is re-checked against them.
- Opened-count beacon and the open-document redirect get per-address limits like the other public routes. A broken or turned-off link looks the same as an unknown one.
- Audit entries for portal on, off and new link; the account export lists portals without tokens (same as statement links); the privacy page gets one sentence.

## Tests to write
Only that client's documents; drafts, cancelled and other clients' documents never appear; totals per currency match the money engine; overdue ordering; 12-month and 50-row limits; `ensureShare` never replaces an existing token; redirect refuses a document of another client or workspace; turned-off and replaced links stop working; counts only from the beacon and not for the owner's own visit; limits; export has no tokens; static-render checks at 320, 375 and 1280 px.

## Not in the first version
Client accounts or passwords, emailing the portal link from the app (copy and paste only), a statement inside the portal, a "pay everything" button, proposals, search, or the client editing anything.

## Open questions for the owner
1. A private link with no client accounts for the first version: yes?
2. History: open items plus the last 12 months (proposed), or open items only?
3. Proposals left out for now (they keep their own link): fine?
