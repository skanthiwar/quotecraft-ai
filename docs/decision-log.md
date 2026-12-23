# QuoteCraft AI: Decision Log

Status values: **Approved** (you confirmed), **Proposed** (my recommendation, not yet confirmed), **Verify** (needs a fact check first).

| # | Area | Decision | Status |
|---|------|----------|--------|
| D1 | Customer | Start with Indian web/app/design agencies (2-10 people) and established freelancers who send 4+ quotes a month | Approved |
| D2 | Positioning | India-first: INR, GST, brief-to-quote speed. AI is a feature, not the moat | Approved |
| D3 | Framework | Next.js (App Router) + TypeScript + Tailwind, deployed on Vercel | Approved |
| D4 | Database | PostgreSQL on Neon via Vercel Marketplace, Drizzle ORM | Approved (re-check Neon/Drizzle versions at M2) |
| D5 | Auth | Better Auth (v1.7) with Drizzle adapter, email+password, mandatory email verification, 10+ char passwords. Google login deferred | Approved |
| D14 | Tenancy | Every user gets a personal `workspace` at sign-up; all customer data will hang off `workspace_id`, never `user_id`. Teams can be added later without a data migration | Approved |
| D15 | DB driver | Neon WebSocket Pool (`drizzle-orm/neon-serverless`), not the HTTP driver, because we need real transactions. App uses the pooled URL; migrations use the direct (unpooled) URL | Approved |
| D16 | Route protection | `proxy.ts` only checks that a cookie exists. Real validation against the DB happens in the `(app)` layout and in every API route. The proxy never redirects away from /sign-in (an expired cookie would loop) | Approved |
| D17 | Email | Resend over plain HTTP. With no key in development, emails are printed to the server terminal; in production a missing key is an error | Approved |
| D6 | PDF | `@react-pdf/renderer` on the server (no headless browser) | Approved (re-check Vercel memory limits at M7) |
| D7 | Money | Integer minor units (paise), single tested server module, AI never touches numbers | Approved |
| D8 | Storage | Private object storage (Vercel Blob or Cloudflare R2), signed URLs | Approved |
| D9 | Billing | No payment integration until after private beta. Plans set manually for beta users | Approved |
| D10 | Payments | Razorpay first for India; international via Merchant of Record later. Stripe India availability unverified | Verify |
| D11 | Hosting plan | Vercel Hobby is non-commercial; move to Pro before charging anyone | Verify |
| D12 | Design | Indigo/midnight palette, Plus Jakarta Sans (headings) + Inter (UI, numbers), pending mockup approval at M1 | Proposed |
| D13 | Architecture | Modular monolith, no microservices, no background queue in MVP | Approved |

## Money engine rules (implemented in `src/lib/money`, D7)
- Amounts are `bigint` minor units (paise). Quantities are strings with up to 3 decimals. Tax and discount rates are integer basis points (1800 = 18%).
- Rounding is half-up. Line amounts are rounded individually; tax is computed once on the taxable amount.
- Order: lines → subtotal → discount (percent or fixed, capped at subtotal) → taxable → tax → total.
- CGST/SGST: the halves always sum exactly to the total tax (SGST takes any odd paisa).
- Not yet built (decide later): tax-inclusive pricing, per-line tax rates, a "round-off to nearest rupee" line, and a confirmed GST-rounding rule from an accountant.
- Safety cap: any figure above 10^13 minor units (₹100 billion) is rejected.

## Open facts to verify
- Competitor prices on their own sites (current figures came from aggregators)
- Vercel function memory limits and Hobby commercial-use terms
- Stripe availability and fees for Indian businesses
- Best-maintained auth library at the time of M3
- Whether GST registration is needed before the first paid subscription (ask an accountant)
