# Design note: installable app (PWA) (proposal, nothing built yet)

Status: approved by the owner on 2026-12-29 (offline page only, no push notifications, generated icon); built on branch `feature/pwa`. Changes while building: sign-out does not clear the worker caches (nothing private is cached, so clearing would only remove the offline page), and `viewport-fit=cover` applies only to the signed-in app.

## 1. Where we are today (read from the code)

- No web app manifest, no service worker, and the only icon is `src/app/favicon.ico`. On a phone the site opens in a browser tab with an address bar; "Add to Home Screen" makes a plain bookmark with a screenshot-style icon.
- The security headers already allow what a PWA needs: `worker-src 'self'`, `manifest-src 'self'` (in `src/lib/csp.ts`). Nothing else in the CSP has to loosen.
- The signed-in app has a bottom tab bar on phones (`mobile-nav.tsx`, fixed to the bottom). It has no safe-area padding, so in a full-screen installed app on a phone with a home bar it would sit under the gesture area.
- Brand: the logo is a "Q" tile in the indigo-to-violet gradient (`#4f46e5` to `#7c3aed`); canvas is `#f7f8fc`; brand ink `#0b1020`.
- Next.js 16 builds a manifest from `src/app/manifest.ts` and icons from `src/app/icon.tsx` / `apple-icon.tsx` (checked in `node_modules/next/dist/docs/app/guides/progressive-web-apps.md`). Turbopack is in use, so we do not add a third-party PWA plugin; a small hand-written service worker is enough and easier to review.

## 2. What "installable" will and will not mean (honest wording)

QuoteCraft keeps all money data on the server and needs a connection to show or save anything. So this is an **installable app, not an offline app**:
- It installs to the home screen or desktop with the QuoteCraft icon, opens full screen without browser bars, and starts faster.
- With no connection it shows a clear "You are offline" page with a Try again button, instead of the browser's dinosaur page.
- It does **not** work offline, and we will not say it does. Nothing you type is saved on the device while offline (the form already says "Network problem, please try again" when a save fails).

## 3. Proposal

### 3.1 Manifest (`src/app/manifest.ts`, no migration)
- Name "QuoteCraft AI", short name "QuoteCraft", `display: standalone`, `start_url: /dashboard` (signed out, the normal sign-in redirect happens), `scope: /`.
- `background_color` canvas `#f7f8fc`, `theme_color` indigo `#4f46e5` (the brand colours already in `globals.css`; also set as the page `themeColor` so the phone's status bar matches).
- Home-screen shortcuts: New quotation, New invoice, Clients (long-press the icon on Android).
- Icons: 192, 512 and a "maskable" 512 (safe-zone padding so Android's round/squircle crops never cut the Q) plus an Apple touch icon 180. These are **generated at build time** from the same "Q on gradient" design (`icon.tsx`/`apple-icon.tsx` with `ImageResponse`), so no binary files are committed and the icon always matches the logo. If you have a final logo file you would rather use, tell me and I will use it instead.

### 3.2 Service worker (`public/sw.js`, hand-written, about 70 lines)
Deliberately small and conservative, because this app holds private financial data:
- **Never caches pages, API responses, PDFs, shared links or anything per-user.** No private data is ever stored on the device by us, so signing out on a shared phone leaves nothing behind.
- Caches only: the offline page and the app icons (when installed), and the hashed JS/CSS/font files under `/_next/static/` (public, immutable, so cache-first is safe and speeds up the second open).
- Page navigations always go to the network first; only if the network fails does it show the offline page.
- Everything under `/api/` is passed straight to the network, untouched (so payments, webhooks, share beacons and uploads behave exactly as today).
- Versioned cache name; on update the old caches are deleted, and the new worker takes over at the next open (no mid-session surprise reload).
- Served with `Cache-Control: no-cache` and the right content type (header rule in `next.config.ts`) so a bad worker can be replaced at once.
- Registered only in production and only from the signed-in app shell, never on the public share, portal, legal or sign-in pages (clients opening a link get exactly today's behaviour).

### 3.3 Install button (no nagging)
- A small "Install app" button in Settings (new short card "Use QuoteCraft like an app"), shown only when the browser says installing is possible (`beforeinstallprompt`) and hidden once installed. It never pops up on its own.
- iPhone has no such event, so on iOS Safari the card shows the two-step instruction (Share, then Add to Home Screen) instead, and only on iOS.
- Already installed: the card says so.

### 3.4 Fit and finish in full-screen
- `viewport-fit=cover` and safe-area padding on the bottom tab bar and the top bar, so nothing hides under a notch or home bar; no change on ordinary browsers (the padding is zero there).
- `apple-mobile-web-app-capable` and a status-bar style so iPhone behaves the same.
- Checked at 320px as always.

### 3.5 Sign-out and shared devices
Because nothing private is cached, sign-out needs no special clean-up. As a belt-and-braces step the sign-out button also asks the worker to drop its (public) caches.

## 4. What it touches

| Area | Change |
| --- | --- |
| `src/app/manifest.ts` (new) | the manifest above |
| `src/app/icon.tsx`, `apple-icon.tsx` (new) | generated icons |
| `src/app/layout.tsx` | `viewport` (theme colour, `viewport-fit=cover`) and Apple web-app tags |
| `public/sw.js` (new) | the worker |
| `src/app/offline/page.tsx` (new) | the offline page (static, public, no data) |
| `src/components/app/register-sw.tsx` (new) | registers the worker, only in production and only inside the signed-in app |
| `src/components/settings/install-app.tsx` (new) + Settings page | the install card |
| `mobile-nav.tsx`, `topbar.tsx` | safe-area padding |
| `next.config.ts` | `no-cache` header for `/sw.js` |
| Tests | manifest content and icon sizes; the worker's rules run against a faked `fetch`/`caches` (pages never cached, `/api` untouched, static files cached, offline page on failure, old caches removed); the install card's three states; layout checks at 320px |

No database change, no new environment variable, nothing for you to run.

## 5. Not in this version
- **Push notifications** (an alert when a client views or pays). They need a database table for each phone's subscription (a migration), a pair of keys you set on Vercel, and a sender in the cron job. They are a good follow-up, and the daily email digest already covers most of the need, so I suggest leaving them out of v1.
- Offline reading or editing of documents (the privacy trade-off above).
- Background sync, share-target (sharing a file into the app), and a store listing (Play Store or App Store packaging).

## 6. Risks and how they are handled
- **A stale cached file after a deploy:** only hashed, immutable files are cached cache-first, so a new deploy simply uses new file names; the worker file itself is never cached.
- **A bad worker locking people out:** the worker is tiny, never intercepts `/api/`, always tries the network first for pages, and can be replaced immediately.
- **Cannot be fully tested here:** I do not open a browser server on your machine, so a real install, the install prompt and the worker running in a real browser are **not** verified before release. I will test the worker's logic against a faked browser, check the manifest and icons, and after the deploy I will fetch the live manifest, icons and `/sw.js` (read-only) and give you a short checklist to try on your phone (install, open, airplane mode).
- **Android vs iPhone differences:** iPhone installs through Safari's Share menu only and has no install event; the card says so.

## 7. Questions for you
1. **Offline behaviour:** an offline page only (recommended, nothing private cached) or also keep recently viewed documents readable offline (convenient, but private figures would then sit on the device)?
2. **Push notifications:** leave out of v1 (recommended) or include them now (adds a migration, two keys for you to set, and more to test)?
3. **Icon:** generate it from the "Q on indigo-violet gradient" tile (recommended), or do you have a final logo file to use?
