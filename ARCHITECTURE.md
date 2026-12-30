# LedgerFlow Architecture

This document describes the architecture, data model, security boundaries, and domain rules of LedgerFlow (`v1.0.1`), matching the implementation in `src/`, `public/`, `Dockerfile`, and `unraid/ledgerflow.xml`.

## High-Level Stack

- **Framework:** Next.js 15 App Router (`output: "standalone"`), React 19, TypeScript 5
- **Styling:** Tailwind CSS 3 with CSS custom properties for runtime theme switching
- **Charts:** Recharts 2 (`ProgressGraphs.tsx`, `SpendTab.tsx` and `SnowballTab.tsx`)
- **Validation:** Zod 4 across API route handlers
- **Database:** SQLite via `better-sqlite3` and Drizzle ORM (`src/db/index.ts`, `src/db/schema.ts`)
- **Deployment:** Single non-root Alpine container (`node:22-alpine`, user `nextjs:nodejs`, port `3080`, persistent `/data` volume)
- **Network Model:** Private Tailscale-only access (`tailscale serve` HTTPS or Unraid Tailscale container integration); never exposed to the public WAN

```text
Browser / Mobile PWA (Tailscale only)
        │
        ├── Public/App Shell ──► Next.js App Router (src/app/)
        │       └── Service Worker (public/sw.js) caches static assets & read-only GET /api/*
        │
        ├── User Session (lf_session cookie, HMAC-SHA256, 14d TTL)
        │       ├── /api/home/*        (Household read-only + private Timesheet summary)
        │       ├── /api/timesheet/*   (Private per-user pay periods & days)
        │       ├── /api/financial/*   (Private per-user debts, bills, txns, SimpleFIN sync)
        │       ├── /api/settings      (Private per-user rates, pay schedule, theme, SimpleFIN token)
        │       └── /api/export        (Private per-user JSON backup & CSV export)
        │
        └── Blind Admin Session (lf_admin_session cookie, HMAC-SHA256, 4h TTL)
                └── /api/admin/*       (Account CRUD & password resets ONLY — zero financial data)
                        │
                        ▼
               SQLite (/data/ledgerflow.db)
```

---

## SQLite Schema (Drizzle ORM)

Defined in [`src/db/schema.ts`](src/db/schema.ts). All user-owned tables reference `users.id` with `ON DELETE CASCADE`:

| Table | Purpose | Key Privacy / Structural Notes |
|---|---|---|
| `app_settings` | Instance-wide key/value config | Stores `admin_password_hash` (`scrypt`) |
| `users` | Account identity & UI preferences | `username` (unique), `displayName`, `passwordHash` (`scrypt`), `isActive`, `isHouseholdMember`, `theme`, `themeMode` |
| `sessions` | Signed-in devices | Deleted on sign-out, password change or reset, so a copied cookie stops working |
| `user_settings` | Per-user schedule, rates, strategy & SimpleFIN | Pay schedule (`seedPayday`, `payFrequency`, `periodEndDayOfWeek`, `paydayLagDays`), rates/accruals, `cashBuffer`, `payoffStrategy`, `shareInHousehold`, `simplefinTokenEnc` |
| `timesheet_periods` | Pay period overrides & metadata | Matched to the schedule by dates, not by period number; stores `periodEndYear`, `periodNumber`, `startDate`, `endDate`, `payDate`, `payDateYear`, `actualNetOverride`, `note` |
| `timesheet_days` | Daily hours entries | Unique `(userId, workDate)`; stores `regHrs`, `otHrs`, `sickHrs`, `compEarnedHrs`, `compUsedHrs`, `vacHrs`, `dhHrs`, `otherHrs`, `note` |
| `bank_accounts` | Checking, savings, cash, HYSA balances | Tracks `accountType`, `institution`, `balance`, optional `externalId` |
| `balance_snapshots` | Historical balance points for graphs | Tracks `snapshotDate`, `checkingTotal`, `savingsTotal`, `debtTotal` |
| `debts` | Active/inactive debt accounts | Tracks `originalBalance`, `currentBalance`, `minPayment`, `apr`, `dueDay`, `sortOrder`, `isActive` |
| `debt_payments` | Per-debt payment history | References `debts.id`; stores `paymentDate`, `amount`, `balanceAfter` |
| `recurring_bills` | Recurring bills tracker | Tracks `category`, `amount`, `dueDay`, `frequency`, `paidOn` (the bill is due again when a new cycle starts), `autoPay` |
| `transactions` | Spend & inflow ledger | Positive `amount` = outflow, negative = inflow; `source` in `manual \| csv \| ofx \| simplefin` |

---

## Authentication & Blind Admin Isolation

Implemented in [`src/lib/auth.ts`](src/lib/auth.ts):

- **Password hashing:** `scrypt` with a 16-byte random salt (`scrypt:<saltHex>:<derivedHex>`), verified with `crypto.timingSafeEqual`.
- **Session cookies:** HMAC-SHA256 signed tokens (`<base64urlPayload>.<base64urlSig>`) verified with `crypto.timingSafeEqual`:
  - User cookie: `lf_session` (`scope: "user"`, 14-day TTL)
  - Admin cookie: `lf_admin_session` (`scope: "admin"`, 4-hour TTL)
- **Server-side sessions:** each token also names a row in `sessions`; without that row the cookie is refused.
- **Request guard:** [`src/lib/route.ts`](src/lib/route.ts) wraps every route with the session check, a cross-site check and input validation. Password attempts are limited in `src/lib/throttle.ts`.
- **Cookie flags:** `httpOnly: true`, `sameSite: "lax"`, `secure: COOKIE_SECURE === "true"`.
- **Secret resolution:** Uses `SESSION_SECRET` (recommended 64-char hex via `openssl rand -hex 32`). If unset, or left at the example value, falls back to a persisted 0600 file at `.session_secret` alongside the SQLite database.
- **Blind Admin Console (`/admin`, `/api/admin/*`):**
  - Strictly scoped to `lf_admin_session`; user sessions cannot call admin routes and admin sessions cannot read user financial/timesheet routes.
  - [`GET /api/admin/users`](src/app/api/admin/users/route.ts) explicitly selects only `id`, `username`, `displayName`, `isActive`, `isHouseholdMember`, `createdAt`, `updatedAt`, and `lastLoginAt`.
  - **Zero** timesheet, bank, debt, bill, transaction, or SimpleFIN data is ever queried or returned by any admin endpoint.
  - Admin password can be configured during the first-run Setup Wizard (stored hashed in `app_settings`) or pre-seeded via `ADMIN_PASSWORD` (constant-time fallback).

---

## Household Privacy Exclusions

Implemented in [`src/lib/household.ts`](src/lib/household.ts) (`buildHouseholdFinancials`):

- Includes only active users where `users.isHouseholdMember === true` AND `user_settings.shareInHousehold === true`.
- Exposes **read-only** aggregate household financials for the Home tab: debt totals, checking/savings totals, net cash available, buffer total, monthly spend, earliest next payday, debts, bills, and balance snapshots.
- **Strictly NEVER queries or returns:**
  - `timesheet_periods` or `timesheet_days`
  - `hourlyRate`, `otMultiplier`, `estimatedTaxRate`, or `actualNetOverride`
  - Personal `note` fields
  - `simplefinTokenEnc` or any bank credentials

---

## Encryption at Rest (SimpleFIN Bridge)

Implemented in [`src/lib/crypto.ts`](src/lib/crypto.ts):

- SimpleFIN Bridge tokens are encrypted before storage in `user_settings.simplefin_token_enc` using **AES-256-GCM** with a random 12-byte IV.
- Wire format: `v1:<iv_base64>:<authTag_base64>:<ciphertext_base64>`.
- Key resolution (`resolveEncryptionKey`):
  1. `LEDGERFLOW_ENCRYPTION_KEY` as 64-char hex (recommended: `openssl rand -hex 32`), or
  2. 32-byte base64, or
  3. SHA-256 digest of a non-empty passphrase.
  4. Local dev fallback only: persists a generated 0600 key at `.encryption_key` alongside the SQLite database.
- Raw tokens are never returned to the client; only masked suffixes (`maskSecret`) and connection status are exposed.

---

## Pay Period Numbering vs. W-2 YTD Grouping

Implemented in [`src/lib/pay-schedule.ts`](src/lib/pay-schedule.ts):

- Supported frequencies: `weekly`, `biweekly`, `semimonthly`, `monthly`.
- **Pay Period Numbering (Yearly Reset by Period End Date):**
  - Periods are generated sequentially anchored to `seedPayday`, `periodEndDayOfWeek`, and `paydayLagDays`.
  - Period numbers reset to `1` each calendar year based on **`periodEndYear`** (the year of the period's `endDate`).
  - Displayed with human-friendly labels such as `2026 — Pay Period 27` (`periodKey: "2026-27"`).
- **W-2 YTD Grouping (by Pay Date Year):**
  - Yearly W-2 totals group periods by **`payDateYear`** (the calendar year of `payDate`, which is `endDate + paydayLagDays`).
  - A pay period ending in late December whose paycheck arrives in early January is numbered in the **ending** year's schedule (e.g., `2026 — Pay Period 27`) while its income counts toward the **new** year's W-2 YTD (`2027`).

---

## Themes

Implemented in [`src/lib/themes.ts`](src/lib/themes.ts) and [`src/app/globals.css`](src/app/globals.css):

- 5 themes × 2 modes (`light` / `dark`), persisted per user in `users.theme` and `users.themeMode`:
  1. `financial` (default)
  2. `midnight-slate`
  3. `nordic`
  4. `emerald-terminal`
  5. `warm-paper`
- `sanitizeTheme` and `sanitizeThemeMode` validate values against allowlists before applying them to prevent invalid classes or flash of wrong theme.

---

## Offline PWA Caching

Implemented in [`public/sw.js`](public/sw.js):

- **Precache (`ledgerflow-static-v2`):** `/`, `/manifest.json`, `/icon.svg`, `/icon-maskable.svg`.
- **Static assets (`/_next/static/*`):** Stale-while-revalidate.
- **Auth & Admin routes (`/api/auth/*`, `/api/admin/*`):** **Never cached** — always bypass the service worker cache.
- **Read-only API GETs (`/api/*`):** Network-first; successful `200` responses are cached in `ledgerflow-api-v2` as an offline fallback snapshot.
- **Mutations (`POST` / `PUT` / `PATCH` / `DELETE`):** Bypass caching completely and fail gracefully when offline.

---

## Runtime Configuration & Container Hardening

- `docker-entrypoint.sh` starts as root to give `/data` to `nextjs`, then drops root with `su-exec`. The app runs as `nextjs` (UID 1001) on port `3080` with `HEALTHCHECK` against `/api/health`.
- Unraid template (`unraid/ledgerflow.xml`) passes `--security-opt no-new-privileges:true` and binds persistent storage to `/mnt/user/appdata/ledgerflow:/data`.
- Runtime secrets (`SESSION_SECRET`, `LEDGERFLOW_ENCRYPTION_KEY`, `ADMIN_PASSWORD`) live strictly in Unraid / `.env` — never in GitHub Actions secrets or source control.
