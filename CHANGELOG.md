# Changelog

All notable changes to LedgerFlow will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

Results of the full audit. See [docs/AUDIT_REPORT.md](docs/AUDIT_REPORT.md).

### Upgrade notes
- Everyone must sign in again once. The database is upgraded automatically on first start; back it up first.
- The container now starts as root only to fix the owner of `/data`, then runs as `nextjs`.

### Added
- Change your own password, restore a JSON backup, manage bank accounts, edit and delete transactions and bills, undo debt payments, and set leave accruals and yearly DH hours.
- Regression, upgrade and running-server tests in CI.

### Changed
- Next.js 15, React 19, Zod 4 and other dependency updates (no known vulnerabilities).
- Transactions load 200 at a time; heavy pages respond several times faster under load.
- Members left out of the household no longer see household finances.

### Fixed
- Sessions end on sign-out and password reset; example secrets are ignored; sign-in attempts are limited.
- CSV sign detection, duplicate imports, bills that stayed paid, pay-schedule changes, credit cards counted as cash, and debts that can never be paid off.
- Offline start, Back button, field labels, keyboard focus, colour contrast and phone layout.

## [1.0.1] - 2026-12-28

### Added
- **Self-hosted Unraid PWA** built with Next.js 14 App Router, TypeScript, Tailwind CSS, Recharts, Drizzle ORM, and SQLite (`better-sqlite3`).
- **Home tab:** Read-only Household Financials (strictly excluding timesheets, pay rates, personal notes, and bank credentials) alongside private Timesheet Summary.
- **Timesheet tab:** Pay Period view with human-friendly yearly-reset labels (numbered by Period End Date year), 4-card banked leave balances (Vacation/Sick/Comp/DH), single-day edit modal, Monthly rollup, and Yearly W-2 YTD view (grouped by Pay Date year).
- **Financial tab:**
  - *Summary:* KPIs, side-by-side Debt and Bank/Savings progress graphs (`YTD` / `1Y` / `3Y` / `5Y` / `Cumulative`), Debts CRUD with per-debt history modal, and recurring bills.
  - *Spend:* SimpleFIN Bridge sync, CSV/OFX import, category breakdown, recurring detector, and inline category editing.
  - *Snowball:* Next paycheck preview, Snowball/Avalanche priority table, and interactive payoff curve slider.
- **Theme selector:** 5 curated themes (`Financial`, `Midnight Slate`, `Nordic`, `Emerald Terminal`, `Warm Paper`) × Light & Dark modes, persisted per user in SQLite.
- **Security & privacy:**
  - Per-user `scrypt` salted password hashing and HMAC-SHA256 HTTP-only `SameSite=Lax` session cookies.
  - Separate blind Admin Console (`/admin`, `/api/admin/*`) for user CRUD and password resets returning zero financial or timesheet data.
  - AES-256-GCM encryption at rest for SimpleFIN Bridge tokens via `LEDGERFLOW_ENCRYPTION_KEY`.
- **Offline PWA:** Service worker caching static assets and read-only `GET /api/*` snapshots while never caching auth/admin routes.
- **Backup & export:** In-app JSON backup and transactions CSV export via `/api/export`.
- **Unraid & CI/CD automation:**
  - Ready-to-install Unraid Docker template (`unraid/ledgerflow.xml`) with `no-new-privileges:true`, `/data` volume mapping, and Tailscale-only guidance.
  - Multi-stage non-root Alpine `Dockerfile` (`node:22-alpine`, port `3080`, `/api/health` check) and `docker-compose.yml`.
  - GitHub Actions workflow (`.github/workflows/docker-publish.yml`) running `tsc --noEmit`, `next lint`, and `vitest run`, and publishing `ghcr.io/tortugas12/ledgerflow` on `main` and `v*` tags via `GITHUB_TOKEN`.
  - Dependabot configuration (`.github/dependabot.yml`) for weekly Monday 9:00 AM `America/New_York` updates across `npm`, `docker`, and `github-actions`.
