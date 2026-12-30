# LedgerFlow Audit Plan

Covers every feature and mode of v1.0.1 (commit `7650d37`): correctness, performance, UI/UX, security and privacy, offline/PWA, and deployment.

**Ground rules**
- The audit finds and documents. Fixes are a separate step, agreed from the findings report.
- It runs on throwaway databases with synthetic data, never on a live LedgerFlow instance.
- SimpleFIN is tested against a local mock server, not a real bank connection.
- A finding counts only with a reproduction: steps, expected result, actual result, evidence.

## 1. Starting point

Typecheck, lint, build and all 15 unit tests pass. The tests cover helper functions only: no API route, component, service worker or container is tested. `npm audit` reports 14 vulnerable packages (4 critical, 6 high, 4 moderate); which ones are reachable in production is still to be triaged.

### Already confirmed while planning

Seen on a production build with a scratch database, unless marked "code".

| # | Finding | Area |
|---|---|---|
| C1 | Reloading while offline shows the login screen, not cached data, so offline viewing fails after a reload | Offline |
| C2 | Financial and household API responses stay in the browser cache after sign-out | Privacy |
| C3 | Transaction search loses focus after one character: typing "kroger" leaves "k" | UX |
| C4 | Importing the same CSV twice reports success both times and duplicates every row | Data |
| C5 | A 3,500-row CSV import fails with "Failed to parse import file" (SQLite variable limit); 2,500 rows works | Data |
| C6 | A copied session cookie still works after sign-out | Security |
| C7 | 30 wrong passwords in a row: no lockout or delay | Security |
| C8 | Impossible dates such as `2026-99-99` are accepted for transactions and the seed payday | Validation |
| C9 | Malformed JSON to the transactions API returns 500 instead of 400 | Validation |
| C10 | With about 10,000 transactions, "All Time" sends 2.5 MB in one response, with no paging | Performance |
| C11 | Nothing writes balance snapshots except demo data, so progress graphs stay empty for real users (code) | Feature gap |
| C12 | No screen to add, edit or delete bills, add or delete transactions, or manage bank accounts (code) | Feature gap |

### Suspected, to be proven or dismissed

| # | Suspicion | Area |
|---|---|---|
| S1 | Bank CSVs that show spending as negative import as income | Data |
| S2 | Bills marked paid never reset for the next period | Correctness |
| S3 | Changing pay frequency or anchor detaches logged days from their periods, changing pay and leave totals | Correctness |
| S4 | When minimums do not cover interest, the projection stops at 360 months but still shows a debt-free date | Correctness |
| S5 | "Next Paycheck Preview" uses the checking balance and never adds the paycheck | Correctness |
| S6 | A second user on a shared device can see the first user's cached data offline (follows from C2) | Privacy |
| S7 | A password reset leaves existing sessions valid | Security |
| S8 | A failed SimpleFIN token claim is saved as "configured"; sync has no timeout or date range | Sync |
| S9 | The JSON backup omits settings and snapshots, and there is no in-app restore | Data safety |
| S10 | Many failed saves show no error (debts, payments, days, bills, categories) | UX |
| S11 | Tables have no index on user or date, so queries slow down as history grows | Performance |
| S12 | Custom imported categories display as the wrong category in the dropdown | UX |

## 2. Test setup

**Datasets**

| Set | Contents | Purpose |
|---|---|---|
| Empty | New user, no demo data | First-run experience, empty states |
| Demo | Built-in demo data | Baseline, screenshots |
| Household | 4 users: sharing, opted out, excluded, disabled | Privacy boundaries |
| Heavy | 5 years: 25k transactions, 1.3k timesheet days, 40 debts, 60 bills, 1.8k snapshots | Performance |
| Hostile | Long names, emoji, HTML, formulas, zero/negative/huge amounts, broken files | Robustness |

**Modes to combine with features**
- Screens: 360, 390, 768, 959/960 (layout breakpoint) and 1440 px; touch and keyboard.
- Appearance: 5 themes x light and dark = 10 combinations.
- Browsers: Chromium for everything; Firefox and WebKit for core flows if they can be installed. A real iPhone/Android install check needs you.
- Network: normal, slow, offline, reconnecting, server down.
- Dates: Dec 31/Jan 1, leap day, daylight-saving change, browser and server in different time zones.
- Pay schedules: weekly, biweekly, semimonthly, monthly.

Not every combination is run. All features run on phone and desktop in the default theme; every screen is then captured in all 10 themes; date and schedule combinations run at the API and unit level.

## 3. Feature stress tests

Each item gets a normal case, boundary values, invalid input, a double submit, a failed request, and a check that data survives a reload.

| Area | What gets tested |
|---|---|
| **Setup** | Wizard with and without demo data, validation, two setups at once, `SEED_DEMO`, `ADMIN_PASSWORD` set by environment versus wizard |
| **Sign-in** | Good/bad/disabled user, session expiry mid-edit, tampered cookies, `COOKIE_SECURE` on HTTP and HTTPS |
| **Home: Household** | Totals against hand-calculated values, all 4 sharing states, mixed pay schedules, debt pop-up, graph ranges YTD/1Y/3Y/5Y/Cumulative |
| **Home: Timesheet summary** | Agrees with the Timesheet tab for the same period |
| **Timesheet: Pay Period** | All 8 hour types, notes, over 24 h in a day, clearing a day, net override set/reset/zero, period switching, numbering at year end (26 vs 27 periods) |
| **Timesheet: Monthly** | Month navigation, periods spanning two months, totals against period view |
| **Timesheet: Yearly** | W-2 grouping by pay date, leave accrual and usage, holiday allowance by year, totals against independent calculation |
| **Financial: Summary** | KPIs, debt add/edit/delete, payment history graph, overpayment, back-dated payments, bill checklist |
| **Financial: Spend** | Month/year/all, search, category filter and edit, category chart, recurring detection false positives and misses, budget remaining |
| **Import** | CSV, TSV, OFX; quoted and multi-line fields, `(12.34)` negatives, date formats, byte-order mark, duplicates, 1 to 50k rows, 2 MB limit |
| **SimpleFIN** | Claim, sync, re-sync, remove; mock returns success, 403, 500, timeout, bad JSON, duplicate IDs, renamed accounts |
| **Financial: Snowball** | Snowball and avalanche, slider 0 to 2,000, zero-interest, unpayable and paid-off debts, checked against an independent amortization |
| **Settings** | Every field at its limits, invalid holiday JSON, themes persisting across devices, privacy opt-out taking effect at once |
| **Export** | JSON and CSV completeness, export then re-import, formula injection, documented backup and restore |
| **Admin Console** | Both entry points, create/edit/disable/reset/delete, 4 h expiry, proof that no financial data is returned, full data removal on delete |
| **Help** | Search, and every claim in Help and the README checked against actual behaviour |

## 4. Cross-cutting audits

**Performance.** Measured on the heavy dataset, on a production build, cold and warm. Proposed targets:

| Measure | Target |
|---|---|
| API response, 95th percentile, single user | under 200 ms |
| Same, 10 simultaneous users | under 500 ms |
| Largest API response | under 500 KB |
| First load on a mid-range phone, Largest Contentful Paint | under 2.5 s |
| Tab switch or filter to usable screen | under 300 ms |
| Memory over a 30-minute mixed load | no steady growth |

Also: query plans, bundle size (home page is 218 KB first load), simultaneous writes, whether password hashing blocks other users, and database growth.

**UI/UX and accessibility.** Walk through the main jobs (log a week, record a payment, import a month, check payday) counting steps and dead ends. Review loading, empty and error states; feedback after saves; destructive-action confirmations; tap targets; wording consistency. Accessibility to WCAG 2.2 AA: contrast in all 10 themes, keyboard use, dialog focus, labels, chart alternatives, 200% zoom.

**Security and privacy.** All 24 API route files tested signed out, as the wrong user, and with an admin-only session. Also brute force, session revocation, stored HTML, cross-site requests, server-side requests through SimpleFIN URLs, secrets in logs or exports, weak or missing secrets at startup, and dependency triage.

**Offline and PWA.** Install, icons, offline launch of each tab, edits while offline, reconnecting, updating to a new version, cache growth, two users on one device.

**Deployment.** (Needs a running Docker service; none was running in the planning environment.) Docker image build, size and non-root user, volume permissions on Unraid, health check, restart during a write, upgrade with existing data (there is no migration system), CI coverage, version mismatch (`package.json` says 1.0.0, docs say 1.0.1).

**Code and product.** Duplicated logic, oversized components, money stored as floating point, test gaps, and a prioritised list of missing features.

## 5. Order of work

1. **Harness.** Datasets, mock SimpleFIN, API and browser test runners.
2. **Correctness.** Money, hours, dates, imports. Wrong numbers matter most in a finance app.
3. **Security, privacy, data safety.**
4. **Feature stress tests** through the UI, then offline and PWA.
5. **Performance and load.**
6. **UI/UX and accessibility** across screens and themes.
7. **Deployment, dependencies, code health.**
8. **Report.** Re-verify every critical and high finding from a clean database first.

If a confirmed issue could be losing or exposing data in a live install, it is reported immediately, not held for the report.

## 6. Deliverables

- **Findings report**: ranked, each with reproduction, evidence, impact and suggested fix.
- **Coverage table**: every row in section 3 marked passed, failed, or not tested with the reason.
- **Performance results** against the targets above.
- **Screenshot set** of every screen, on phone and desktop, in all themes.
- **Reusable tests** kept in the repo, so fixes can be proven and regressions caught.
- **Fix roadmap** grouped into fix now, next release, later.

| Severity | Meaning |
|---|---|
| Critical | Data loss, private data exposed, or account takeover |
| High | Wrong money or hours, or a main feature unusable |
| Medium | Feature works but misleads, fails silently, or needs a workaround |
| Low | Polish, consistency, minor accessibility |

**Done when** every row in section 3 has a result, every suspicion in section 1 is confirmed or dismissed, and every critical and high finding has been reproduced twice.
