# QuoteCraft AI

AI-assisted proposals and GST-ready quotations for Indian freelancers and agencies.
Next.js (App Router) + TypeScript + Tailwind CSS, deployed on Vercel.

> Status: early development (milestone M2, foundation). See [docs/decision-log.md](docs/decision-log.md).

## Requirements

- Node.js 20.9 or newer (developed on Node 26)
- pnpm 12 (`npm install -g pnpm`)
- Git

## Getting started

```bash
pnpm install
cp .env.example .env.local   # Windows PowerShell: Copy-Item .env.example .env.local
pnpm dev
```

Open http://localhost:3000.

## Database and login

1. Create a Neon project. In the dashboard open **Connect** and copy two strings:
   the **pooled** one into `DATABASE_URL` and the **direct** one into `DATABASE_URL_UNPOOLED`.
2. Put a random 32+ character string in `AUTH_SECRET` (see `.env.example`).
3. Create the tables: `pnpm db:migrate`
4. `pnpm dev`, then open `/sign-up`. Without a Resend key, the verification link is
   printed in the terminal running `pnpm dev`.

Changing the schema: edit `src/db/schema/*`, run `pnpm db:generate` (creates a SQL file in
`drizzle/`, commit it), then `pnpm db:migrate`. Tests (`pnpm test`) run the real migrations
against an in-memory Postgres, so no database is needed to run them.

## Scripts

| Command | What it does |
|---|---|
| `pnpm dev` | Start the development server |
| `pnpm build` | Production build (must pass before every push) |
| `pnpm start` | Run the production build locally |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | TypeScript check without building |
| `pnpm test` | Unit and database tests (Vitest) |
| `pnpm db:generate` | Create a migration file from schema changes |
| `pnpm db:migrate` | Apply migrations to the database in `.env.local` |
| `pnpm db:studio` | Browse the database in your browser |

## Project layout

```
src/app/              Routes. (app)/ is the signed-in area.
src/components/ui/    Reusable UI primitives (Button, StatusBadge)
src/components/app/   App shell (sidebar, top bar, mobile nav)
src/components/brand/ Logo and brand pieces
design/mockups/       Static HTML design mockups (reference only)
docs/                 Decision log and research notes
```

Design tokens live in `src/app/globals.css`. Change colours and fonts there,
not in individual components.

## Environment variables

Documented in [.env.example](.env.example). Real values go in `.env.local`
(never committed). On Vercel, set them in Project Settings > Environment Variables.

## Deployment

1. Push to GitHub.
2. Import the repository in Vercel. The Next.js preset needs no configuration.
3. Every branch gets a preview deployment; `main` deploys to production.

## Project rules

- All money is calculated on the server in integer minor units (paise). AI never sets prices or totals.
- No secrets in Git. Subscription limits are enforced on the backend.
