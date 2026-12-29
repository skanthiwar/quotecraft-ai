# Design note: handing the owner role to someone else (approved and built; migration 0037)

Built as recommended: two-step offer the other person must accept, old owner becomes admin, online-payment keys and the owner daily summary are removed on handover, blocked while a paid subscription runs, trial counts from workspace creation, offer lasts 7 days, one open offer per workspace. The migration drafted below as 0036 is actually **0037** (table `ownership_transfers`).

Follow-up to team roles (`docs/design-team-roles.md`, migration 0034). Today the owner can never change: "the owner role is never handed out" and the owner cannot leave. A freelancer who sells the business, or hands it to a partner, has no way out.

## 1. What "owner" actually means in the code

Owner is stored in TWO places that must always agree: `workspaces.owner_user_id` (restrict foreign key) and the owner's `workspace_members` row (role `owner`). Things that follow the owner:

| Thing | Where | What happens on a handover |
|---|---|---|
| Billing and the subscription | `subscriptions` is per workspace, but the card is the old owner's Razorpay payer | Danger: see Rule 3 |
| Online payments (Pay now) keys | `payment_gateways` (the old owner's Razorpay account) | Danger: client money would keep going to the PREVIOUS owner. See Rule 4 |
| Owner's daily summary | `owner_digests.user_id`, sent to that person's email | Must stop; new owner switches it on |
| Replies to receipts and "I have paid" notices | follow `owner_user_id` (gateway.ts, paid route) | Follows the new owner. Intended |
| Trial start | `trial.ts` and the trial-ending email use the owner USER's sign-up date | Would jump to the new owner's date. See Rule 6 |
| Deleting the account | `auth.ts` deletes workspaces by `owner_user_id`; refused while teammates exist | After a handover the old owner is no longer the owner, so deleting their account leaves the workspace safe |
| Download your data / delete account / plan | permission actions `billing`, `gateway`, `digest`, `data_export` | Move with the role |

## 2. Proposal

**Two steps, so nobody is made the owner without agreeing.** Owning a workspace brings billing and the duty to keep other people's data.

1. The owner opens Settings → Team, picks a current member, presses **Hand over ownership**, types the workspace name to confirm and sends the offer. One open offer per workspace; it expires after 7 days; the owner can cancel it.
2. The chosen member sees "X offers you ownership of <workspace>" in their Settings → Team (and gets an email when email is set up; in test mode it only appears on screen). They read what changes and press **Accept** or **Decline**.
3. On Accept, ONE transaction: lock the workspace row (the same lock role changes already use), check the offer is still open, the old owner is still the owner, and the new person is still a member; set `owner_user_id`; set the new person's role to owner; set the old owner's role to **admin**; apply the clean-ups below; mark the offer accepted; write an activity-log entry for both people.

## 3. Rules and consequences

1. **Only the owner can offer** (new owner-only action `ownership`, named by the route; the route-coverage test will check it). Only the chosen member can accept or decline. A removed or departed member's offer is void. An offer cannot be made to yourself.
2. **Any member can be chosen**, including an accountant (they become owner). The screen shows the person's current role.
3. **No handover while a paid subscription is running** (status active, authenticated or pending). The payer is the old owner's card and changing the payer is a Razorpay matter: cancel it (it keeps Pro until the period ends) or wait, then hand over. Billing is off today, so this only matters once it is on; the check and its message are built now so it cannot be forgotten.
4. **Online-payment keys and the daily summary are cleared on acceptance.** The saved Razorpay keys belong to the old owner's account; leaving them would send clients' money to the previous owner. After the handover "Pay now" is off until the new owner connects their own keys. Both people are told this on screen BEFORE the offer is sent and again before Accept. The UPI ID and bank details in the business profile are business data: they stay, and the screen reminds the new owner to check them.
5. **The old owner becomes an admin** (recommended), not removed. They keep working and can leave afterwards with the normal Leave button. Alternatives (become member, or leave at once) are one line each in the code, but admin is the least surprising for a partner stepping back.
6. **Trial anchor:** change `trial.ts` to count from the workspace's creation instead of the owner user's sign-up. For every existing account the two are the same moment (the workspace is made at sign-up), so nothing changes today, and a handover cannot reset or cut a trial. Billing is off, so no user sees this.
7. **Seat cap, roles, invitations** are unchanged. A pending invitation made by the old owner stays valid.
8. **Account deletion:** an owner who is handing over cannot delete their account while an offer is open (cancel it first).

## 4. Data (migration 0036, additive, shared with `docs/design-expenses-more.md`)

New table `ownership_transfers`: id, workspace_id (cascade), from_user_id and to_user_id (cascade), status (`pending`, `accepted`, `declined`, `cancelled`), created_at, expires_at, resolved_at. A partial unique index on workspace_id where status is `pending` allows one open offer. Expiry is checked when read; an expired offer is simply not valid (no job).

## 5. Routes and screens

- `POST /api/team/ownership` (offer; owner only; needs the typed workspace name), `DELETE` (cancel), `POST /api/team/ownership/respond` (accept or decline; signed-in target only). The target is identified by the session, never by an id in the body.
- Settings → Team: "Hand over ownership" button (owner only) with the consequences list; an offer card for the target; a "waiting for <name>" line for the owner. Layout at 320 px.
- Activity log gains `team.ownership_offer`, `.ownership_cancel`, `.ownership_decline`, `.ownership_accept` (names and roles only, no emails in the details).

## 6. Questions for you

1. **Two-step with acceptance** (recommended) or an instant handover by the owner alone?
2. After the handover the old owner becomes **admin** (recommended), a plain member, or leaves?
3. **Clear the online-payment keys and the daily summary** on handover (recommended) or leave them in place?

## 7. Tests to write

Only the owner offers; self, non-member, second open offer, expired offer; accept moves both columns and both roles together; two quick accepts or an accept racing a role change or a removal leaves exactly one owner; accept after the target was removed fails; subscription active refuses; gateway rows and digest row are gone after accept and Pay now is hidden; receipts and paid notices now go to the new owner; old owner is admin and can leave; old owner deleting their account afterwards leaves the workspace; trial anchor unchanged for existing accounts; the route-coverage test passes with the new action; routes by all four roles; account export; screens.

## 8. Not verified (will say so when built)

The offer email arriving (needs a verified sender), real clicking, a real Razorpay handover with a live subscription.
