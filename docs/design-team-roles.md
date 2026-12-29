# Design note: team members and roles (proposal, nothing built yet)

## 1. What this is for

Today one person owns a workspace and is the only one who can use it. Small agencies and freelancers with a helper need two things that a shared password cannot give safely:

- **A teammate** who can create quotations, invoices and expenses without being able to touch the money settings or see everything.
- **An accountant (CA)** who can open the GST register, GSTR-1 preparation, expenses and the profit view, and cannot change anything. For Indian small businesses this is probably the most requested kind of access.

Everyone who signs in must still see only their own workspace's data. That rule does not change.

## 2. What exists today (read from the code)

- **The groundwork is there.** `workspace_members` (workspace, user, role) exists, with a role column of `owner`, `admin` or `member`. Every user gets a personal workspace and one `owner` row at sign-up. Nothing uses the roles yet.
- **The session has no role.** `getSession` and `getSessionFromRequest` (`src/lib/auth/session.ts`) look up the user's **first** membership and return `{ user, workspaceId }`. There is no way to choose a workspace if a user belongs to two.
- **Nothing checks who is asking, only whose workspace it is.** 49 API routes and 28 pages take the session and filter every query by `workspaceId`. None asks "is this person allowed to do this?". Today that is fine because every workspace has exactly one person.
- **Sign-in needs a verified email** (`requireEmailVerification: true`), which is what lets an invitation trust the invited email address.
- **Account deletion** deletes every workspace the user owns (`auth.ts` `beforeDelete`), which would wipe a team's data if an owner with teammates deleted their account.
- **Plans are per workspace** (`plans.ts`): limits on documents, AI drafts and repeating invoices. There is no seat concept.
- **The activity log already records who did what** (`audit_log.user_id`), and documents record `created_by_user_id`.
- **Emails** go through Resend (`sendEmail`), so an invitation email fits the existing pattern. Owner-only notifications (daily digest, trial ending) go to the owner's address today.

## 3. Proposal (version 1)

### 3.1 Four roles

| Role | Who it is for | In one line |
| --- | --- | --- |
| **Owner** | The person who created the workspace (exactly one) | Everything, including billing and deleting the account |
| **Admin** | A trusted partner or office manager | Everything except billing, deleting the account and changing the owner |
| **Member** | A teammate who does the work | Creates and edits documents, clients and expenses; no settings, no deleting numbered documents |
| **Accountant** | Your CA | Read-only: documents, clients, expenses and every report, plus downloading the CSVs |

`workspace_members.role` is plain text, not a database constraint, so adding `accountant` needs **no change to the existing column**.

### 3.2 What each role may do (the permission table)

One table in one file (`src/lib/auth/permissions.ts`) is the single source of truth. Each action has a name, and each role either has it or does not.

| Area | Owner | Admin | Member | Accountant |
| --- | :-: | :-: | :-: | :-: |
| View documents, clients, expenses, dashboard | yes | yes | yes | yes |
| View GST register, GSTR-1, money in and out, downloads (CSV) | yes | yes | yes | yes |
| Create and edit quotations, proposals, invoices, credit notes, clients, templates | yes | yes | yes | no |
| Mark Sent / Paid / Cancelled, record payments, send emails, share links | yes | yes | yes | no |
| Add and edit expenses | yes | yes | yes | no |
| Delete drafts, quotations, proposals, expenses, clients | yes | yes | no | no |
| Repeating invoices, automatic reminders, scheduled sends | yes | yes | no | no |
| Business profile (GSTIN, bank details, logo), document numbering | yes | yes | no | no |
| Online payments (Razorpay keys) | yes | no | no | no |
| Billing and plan | yes | no | no | no |
| See the activity log | yes | yes | no | no |
| Download "all my data", delete the account | yes | no | no | no |
| Invite, change the role of, and remove members | yes | yes (not the owner or other admins) | no | no |

Rules that never change by role: numbered invoices and credit notes can never be deleted (cancel them), the money rules and the server-side plan limits apply to everyone, and no role can read another workspace.

### 3.3 Making sure no route is forgotten (the main risk)

49 routes and 28 pages must each state what they need. The plan:
- `getSessionFromRequest` and `requireSession` now also return `role`.
- A small helper `requireCan(session, "invoice.edit")` returns a ready-made 403 ("Your role cannot do this") or lets the request through. Pages use the same helper and show a plain "not available for your role" screen instead of the form.
- **A test walks every route file** under `src/app/api` and fails if a file that reads the session does not also name a permission (an explicit allow-list covers the few that are deliberately open to every role, such as signing out). A forgotten check then fails the test suite instead of shipping.
- Buttons the role cannot use are hidden in the screens, but **the server check is the real rule**: hiding is a convenience, never security.

### 3.4 Inviting someone

1. The owner or an admin opens **Settings → Team**, enters an email and chooses a role (Admin, Member or Accountant).
2. We store an invitation and email a link `/join/<token>`. The token is 32 random bytes; **only its hash is stored**, the link is single-use, expires in 7 days, and can be cancelled from the Team page at any time. Sending again replaces the old link.
3. The person opens the link. If they are not signed in they sign in or create an account **with that exact email** (the sign-up form is prefilled and the email must be verified, which the app already requires). A signed-in person whose email does not match is told so and nothing is joined.
4. They accept, a membership row is added, and they land in the workspace.
5. The page never reveals whether an email already has an account.

### 3.5 Belonging to two workspaces

Because every user already has a personal workspace, an invited person will have two. So that the app knows which one they mean:
- A small cookie `qc_ws` holds the chosen workspace id. **It is not trusted**: every request checks that the signed-in user really is a member of that workspace, so a forged value simply fails. Without a valid cookie they get the workspace they own.
- The top bar shows the workspace name, and a switcher when there is more than one. Switching is a small POST that sets the cookie.
- The role shown and enforced is always the role **in the selected workspace**.

### 3.6 Removing people, leaving, and ownership

- Removing a member takes effect **at once**: access is checked against the membership on every request, not stored in a session.
- Their documents and activity stay with the workspace (they are the business's records). The activity log shows who did what.
- A member can leave a workspace themselves. Their personal workspace is untouched.
- **An owner who still has teammates cannot delete their account.** They are told to remove the team first. Transferring ownership is left for version 2 and is listed on the page as "not yet".
- Changing someone's role or removing them is written to the activity log.

### 3.7 Seats and plans

Version 1 puts no new price on this: the plan stays per workspace. A named constant caps a workspace at **5 people including the owner** (and 20 pending invitations), checked on the server. Per-seat pricing is a decision for when billing goes live.

### 3.8 What teammates see and do not see

- **Everyone in the workspace sees all of the workspace's documents, clients and expenses** (it is one business). Members are not limited to "their own".
- Documents and the activity log show who created or changed something.
- Daily digest, trial-ending and other owner notices still go to the owner only.
- Emails to clients are unchanged (they come from the business and the reply-to is the business).

## 4. Data

- **One new table, `workspace_invites`** (id, workspace, email, role, token hash, invited by, expires at, accepted at, cancelled at, created at), with a unique index on the token hash and an index on workspace. This is **migration 0034**, purely additive; you run `pnpm db:migrate` and I check it read-only.
- No change to `workspace_members` or any existing table.
- Account export includes the team list for the owner.

## 5. What it touches

| Area | Change |
| --- | --- |
| `src/lib/auth/permissions.ts` (new) | the table above, `can(role, action)`, `requireCan` |
| `src/lib/auth/session.ts` | role in the session, workspace chosen by cookie with a membership check |
| All 49 API routes and the write pages | one `requireCan` line each; a test enforces it |
| `src/lib/team/` (new) | invite, accept, cancel, change role, remove, leave; seat caps |
| `src/app/api/team/**` and `api/workspace/switch` (new) | routes with rate limits and activity-log lines |
| `src/app/join/[token]` (new, public) | the accept page; added to the public routes |
| Settings → Team (new section) | members, pending invitations, invite form; mobile layout checked at 320px |
| Top bar | workspace name and switcher |
| Screens | hide actions the role cannot use; "not available for your role" page |
| `src/lib/email/` | invitation email in the existing email design |
| `auth.ts` | block owner account deletion while teammates exist |
| `proxy.ts` | no change (`/join` is public by design; the page checks the token) |

## 6. Tests to write

- The permission table: every role and every action against the table above.
- **The route test**: every route that reads the session names a permission.
- Per role against real routes: a member cannot reach billing, gateway keys, numbering, business profile, delete expenses, export "all my data"; an accountant gets 403 on every write route and 200 on every read and CSV route; an admin cannot change the owner or another admin.
- Escalation: nobody can change their own role, invite above their own level, remove the last owner, or make a second owner.
- Invitations: wrong email, expired, cancelled, already used, replaced by a newer link, token for another workspace, forged token; accepting twice does not add two memberships; the stored value is a hash.
- Two workspaces: cookie for a workspace the user is not in is ignored; the role comes from the selected workspace; data never crosses between them.
- Removed member loses access on the next request.
- Owner deletion blocked while teammates exist; a member deleting their account leaves the workspace intact.
- Seat cap and pending cap.
- Number series stay gap-free and unique when two people issue invoices in the same moment.
- Screens at 320, 375 and 1280px.

## 7. Not in version 1 (listed on the page so nothing is silently missing)

Transferring ownership, per-person document visibility ("only my own"), approval flows, per-seat pricing, single sign-on, two-factor sign-in, custom roles, an accountant who works for several clients (one login across workspaces is possible through the switcher, but there is no accountant dashboard), and notifications to teammates.

## 8. Honest limits

- This is the biggest change to the app's security model so far. The per-route work is mechanical but wide, which is why the route test and the permission table matter more than any single screen.
- I can test every rule with real routes against a real (in-memory) database. I cannot test the invitation email arriving, the accept flow in a real browser, or the switcher on a real phone.

## 9. Questions for the owner (recommended answer first)

1. **Four roles** (Owner, Admin, Member and a read-only Accountant) as in the table? Recommended: yes. The alternative is to build only the read-only Accountant first, which is smaller but leaves out teammates.
2. **Everyone sees all of the workspace's documents**, rather than members seeing only their own? Recommended: yes, it is one business.
3. **A cap of 5 people per workspace and no new price for now**, and **no ownership transfer yet** (an owner with a team must remove the team before deleting the account)? Recommended: yes.

One migration (0034), which you run. No new environment variable.
