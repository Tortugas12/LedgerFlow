# LedgerFlow — Self-Hosted Unraid Finance & Timesheet PWA

LedgerFlow is a single-container, self-hosted **Next.js App Router + TypeScript + SQLite (Drizzle ORM)** Progressive Web App designed for Unraid behind **Tailscale-only** private access.

## Key Features
- **3 Main Tabs (Equal Desktop & Mobile Priority):**
  - **Home:** Read-only *Household Financials* (strictly excludes timesheets, pay rates, and bank credentials) + private *Timesheet Summary*.
  - **Timesheet:** *Pay Period* (human-friendly labels like `2026 — Pay Period 27`, resetting to `Pay Period 1` each year by Period End Date year, 4-card banked balances for Vacation/Sick/Comp/DH, single-day edit popup modal), *Monthly*, and *Yearly* (W-2 YTD grouped by **Pay Date year**).
  - **Financial:** *Summary* (KPIs, side-by-side Debt & Bank/Savings progress graphs with `YTD / 1Y / 3Y / 5Y / Cumulative`, Debts CRUD + per-debt History graph modal + recurring bills), *Spend* (SimpleFIN Bridge sync, CSV/OFX import, category breakdown, recurring detector, inline category edits), and *Snowball* (next paycheck preview, priority table, payoff curve slider).
- **Theme Selector (in Settings):** 5 curated themes × Light & Dark modes (`Financial` default, `Midnight Slate`, `Nordic`, `Emerald Terminal`, `Warm Paper`), persisted per user in SQLite with zero flash on load.
- **Security & Privacy:**
  - Per-user `scrypt` salted password hashing + HMAC-SHA256 HTTP-only `SameSite=Lax` cookies (no cross-account switcher).
  - Separate **blind Admin Console** (`/admin` or Menu → Admin Console) with its own password for user CRUD/reset while returning **zero** financial or timesheet data.
  - SimpleFIN Bridge tokens encrypted at rest with **AES-256-GCM** using `LEDGERFLOW_ENCRYPTION_KEY`.
- **Offline PWA:** Caches static assets and read-only GET snapshots for offline viewing when Tailscale is unreachable (edits fail gracefully with an offline banner).

---

## Option A: Deploy on Unraid via GitHub Container Registry (Recommended)

### 1. Create the GitHub Repo & Push Manually
Create a new repository at `https://github.com/Tortugas12/ledgerflow` (empty, no README/gitignore), then push the extracted bundle from your terminal:

```bash
git init -b main
git add .
git commit -m "Initial LedgerFlow v1.0.1 with Unraid template & GHCR workflow"
git remote add origin https://github.com/Tortugas12/ledgerflow.git
git push -u origin main
```

Optional release tag (publishes semver tags in addition to `latest`):
```bash
git tag v1.0.1
git push origin v1.0.1
```

### 2. GitHub Actions CI & GHCR Image Visibility
On every push to `main` (and PRs for checks), `.github/workflows/docker-publish.yml` runs:
1. `npm run typecheck` (`tsc --noEmit`)
2. `npm run lint` (`next lint`)
3. `npm test` (`vitest run`)
4. `npm run build`, then `npm run test:server` against the built app
5. Builds and pushes `ghcr.io/tortugas12/ledgerflow:latest` (plus `sha-*` and semver tags on `v*` tags) using `GITHUB_TOKEN` (`packages: write`).

> **Secrets note:** No manual GitHub Actions secrets are required for GHCR publishing. Runtime secrets (`SESSION_SECRET`, `LEDGERFLOW_ENCRYPTION_KEY`, `ADMIN_PASSWORD`) belong strictly in Unraid (or your local `.env`), never in GitHub.

**Unraid pull access:**
- **Public package (easiest):** On GitHub → `Tortugas12/ledgerflow` → **Packages** → `ledgerflow` → **Package settings** → **Change visibility → Public**.
- **Private package:** Create a GitHub Personal Access Token (classic) with `read:packages` scope and run on Unraid terminal once:
  ```bash
  echo "<YOUR_PAT>" | docker login ghcr.io -u Tortugas12 --password-stdin
  ```

### 3. Install the Unraid Docker Template
Copy `unraid/ledgerflow.xml` to your Unraid USB template folder (either from the bundle or via `curl` after pushing to GitHub):

```bash
curl -fsSL https://raw.githubusercontent.com/Tortugas12/ledgerflow/main/unraid/ledgerflow.xml \
  -o /boot/config/plugins/dockerMan/templates-user/my-ledgerflow.xml
```

Then in the Unraid WebUI:
1. Go to **Docker → Add Container** → select **`ledgerflow`** from the *Template* dropdown.
2. Generate two separate 64-character hex secrets on your terminal or Unraid shell:
   ```bash
   openssl rand -hex 32   # paste into SESSION_SECRET
   openssl rand -hex 32   # paste into LEDGERFLOW_ENCRYPTION_KEY
   ```
3. Verify the template mappings:
   - **Repository:** `ghcr.io/tortugas12/ledgerflow:latest`
   - **WebUI Port:** `3080` → container `3080`
   - **App Data (`/data`):** `/mnt/user/appdata/ledgerflow`
   - **`COOKIE_SECURE`:** `false` for plain Tailscale HTTP, or `true` when using HTTPS (`tailscale serve`)
   - **`ADMIN_PASSWORD`:** optional (leave blank to set during the first-run Setup Wizard)
   - **`DATABASE_PATH`:** `/data/ledgerflow.db` (advanced)
   - **`SEED_DEMO`:** `false` (advanced; set `true` only if you want sample demo data auto-seeded on an empty DB)
4. Click **Apply**.

### 4. Private Tailscale-Only Access (Never Expose to WAN)
- **Option 1 (Unraid Tailscale Integration):** Enable the Tailscale toggle directly inside the Unraid container template and keep port `3080` off your router port-forwards.
- **Option 2 (Tailscale Serve with HTTPS — recommended for mobile PWA install):**
  ```bash
  tailscale serve --bg http://127.0.0.1:3080
  ```
  Then set `COOKIE_SECURE=true` in the Unraid template and restart the container.

---

## Option B: Docker Compose (Build Locally on Unraid)

1. Extract the bundle to `/mnt/user/appdata/ledgerflow-src`.
2. Copy `.env.example` to `.env`, generate `SESSION_SECRET` and `LEDGERFLOW_ENCRYPTION_KEY` (`openssl rand -hex 32`), and set `BIND_ADDRESS` to your Unraid **Tailscale IP**.
3. Run:
   ```bash
   mkdir -p /mnt/user/appdata/ledgerflow
   docker compose up -d --build
   ```

---

## First-Run Setup, Backup & Restore

On first launch (zero users in SQLite), the **Setup Wizard** prompts you to create your first user account and set a separate blind Admin password.

All persistent data lives inside `/mnt/user/appdata/ledgerflow` (mounted to `/data`):
- In-app backups: **Settings → Bank Sync & Backups** (`Export JSON Backup` / `Export Transactions CSV`).
- Safe SQLite backup:
  ```bash
  docker exec ledgerflow sqlite3 /data/ledgerflow.db ".backup '/data/backup-$(date +%F).db'"
  ```
- Restore a JSON backup: **Settings → Bank Sync & Backups**.
- Restore a SQLite backup:
  ```bash
  docker stop ledgerflow
  cp /mnt/user/appdata/ledgerflow/backup-YYYY-MM-DD.db /mnt/user/appdata/ledgerflow/ledgerflow.db
  rm -f /mnt/user/appdata/ledgerflow/ledgerflow.db-wal /mnt/user/appdata/ledgerflow/ledgerflow.db-shm
  docker start ledgerflow
  ```

## One-Time Google Sheets Migration
Export any sheet tab as CSV or TSV (`File → Download → Comma Separated Values`), then paste it into **Financial → Spend → Import CSV/OFX**. Date and Amount columns are detected automatically.

## Development & Verification
```bash
npm ci
npm run typecheck
npm run lint
npm test
npm run build
npm run test:server
```

## Layout & Navigation Notes
- Responsive shell designed for equal desktop and mobile PWA priority: 3 primary tabs (**Home**, **Timesheet**, **Financial**) plus **Settings**, **Help**, and the separate blind **Admin Console** (`/admin`).
- **Offline mode:** Static assets and read-only `GET /api/*` snapshots remain viewable offline; auth and admin endpoints are never cached, and writes show an offline banner when disconnected.

## Documentation & License
- [ARCHITECTURE.md](ARCHITECTURE.md) — Schema, auth & blind Admin isolation, Household privacy exclusions, AES-256-GCM encryption, pay period vs. W-2 YTD rules, themes, and PWA caching.
- [docs/AUDIT_REPORT.md](docs/AUDIT_REPORT.md) — What the full audit found, fixed and could not test.
- [CHANGELOG.md](CHANGELOG.md) — Release history (`v1.0.1`).
- [LICENSE](LICENSE) — MIT License (Copyright © 2026 Rob Garbe / Tortugas12).
