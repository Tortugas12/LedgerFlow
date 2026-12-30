# LedgerFlow audit report

30 December 2026. Follows [AUDIT_PLAN.md](AUDIT_PLAN.md). Everything listed under "Found and fixed" is fixed on this branch.

## Result

| Suite | What it covers | Before | After |
|---|---|---|---|
| Security | sign-in, sessions, privacy between users, admin, bad input | 21 of 33 | 33 of 33 |
| Data | imports, bills, debts, pay periods, leave, backup and restore | 14 of 58 | 58 of 58 |
| Browser | every screen, phone and desktop, keyboard, labels, layout | 8 of 24 | 24 of 24 |
| Offline | saved screens, sign-out, updates, lost connection | 3 of 10 | 12 of 12 |
| Contrast | text and control colours in all 10 theme and mode pairs | 5 of 10 | 10 of 10 |
| Performance | one user, ten users, mixed load | 3 of 6 | 6 of 6 |

Failed checks are not the same as bugs: one fault often failed several checks. Two offline checks were added during the
fixes. Known dependency vulnerabilities (`npm audit`) went from 14 to 0.

## Found and fixed

### Serious

1. **The example secret let anyone forge a sign-in.** If `SESSION_SECRET` was left at its `.env.example` value, a valid cookie could be made for any user. That value is now ignored and a private one is generated.
2. **Signing out or resetting a password did not end sessions.** A copied cookie kept working for 14 days. Sessions are now stored on the server and end at once.
3. **A member left out of the household could still see its finances.**
4. **Outdated libraries with critical advisories**, including one in the web framework's image handling.
5. **Unlimited password guessing**, and no browser content policy.
6. **Bank CSV files came in backwards.** Many banks write purchases as negatives, and these were recorded as income.
7. **Importing the same file twice duplicated it**, and some unreadable rows disappeared without a message.
8. **Bills stayed "Paid" forever.** They now become due again each cycle.
9. **Changing the pay schedule could attach logged days to the wrong period.**
10. **On Unraid the database could be unwritable.** The app runs as its own user, but Unraid creates the data folder as root. The container now fixes the owner before dropping root.

### Money shown wrongly

- Credit card balances counted as cash.
- The household graph dipped when members had updates on different days.
- A year of spending was compared with one month's budget.
- A debt whose interest outgrows its payments was shown with a payoff date.
- The Snowball table said "Paid Off" for debts that the next payment would clear.
- Graphs spaced points evenly instead of by date.
- Everyday shopping was detected as a recurring charge, and "Las Vegas" matched the "gas" category.

### Usability

- Opening the app without a connection showed the sign-in page instead of the saved screens.
- The JSON backup was kept in the browser's cache.
- The browser's Back button left the app.
- Many fields had no label for screen readers; pop-ups did not hold keyboard focus; some help pop-ups opened off-screen.
- Five of the ten theme and mode pairs had text that was too faint.
- iPhones zoomed in when a field was tapped, and the home-screen icon was missing.

### Added because the audit found no way to do it

Changing your own password, restoring a JSON backup, managing bank accounts by hand, editing and deleting transactions
and bills, undoing a debt payment, and setting leave accruals and yearly DH hours.

## Speed

Test data: one account with 25,000 transactions over five years, 1,800 balance points, 40 debts and 60 bills. Times are for the slowest 5% of requests.

| Request, ten users at once | Before | After |
|---|---|---|
| Household | 697 ms | 225 ms |
| Financial summary | 1,230 ms | 168 ms |
| Transactions, one month | 1,215 ms | 212 ms |
| Transactions, all | 2,115 ms | 234 ms |
| Transactions, search | 1,751 ms | 403 ms |

- With one user, every request takes 33 ms or less. The largest response fell from 5,542 KB to 70 KB.
- Under mixed load: 3,388 requests with no errors. The same test gave 1,036 errors before.
- In the last run memory rose from 263 to 321 MB during that load. An earlier run stayed flat near 250 MB. A longer run has not been done, so a slow leak is not ruled out.
- **One thing got worse:** the first page load grew from 218 to 248 KB, from the framework upgrade and the new features.

## Container

The Docker image was built and run here, with only the package server address and the sandbox's certificate changed.

- With a data folder owned by root, the old behaviour failed ("attempt to write a readonly database"). The new image starts, and the app runs as `nextjs`.
- A small database with the 1.0.1 layout upgraded on first start, and the old password and bills still worked.
- The container was restarted during 200 writes. All 152 writes the app had confirmed were still there, and the sign-in survived.
- The health check passes. The image is 363 MB on disk.

## Changes you will notice

- Everyone must sign in again once after upgrading.
- Members left out of the household see a short message instead of its finances.
- "Next Paycheck Preview" uses the cash you have now. It does not add the coming paycheck.
- Leave cards show all-time balances, not one year's.
- `SEED_DEMO` works through the setup wizard only.

## Known limits, not changed

- There is no way to change or recover the admin password inside the app.
- Money is stored as decimal numbers and rounded to cents, not as whole cents.

## Not tested

- A real iPhone or Android phone, Firefox and Safari. Browser checks used Chromium with phone sizes.
- A real Unraid server, and Tailscale.
- A real SimpleFIN account. Sync was tested against a stand-in server.

## Your checklist

**Unraid**
1. Back up: `docker exec ledgerflow sqlite3 /data/ledgerflow.db ".backup '/data/before-upgrade.db'"`
2. Update the container. Sign in and check that balances, bills, debts and timesheets are all there.
3. Run `docker exec ledgerflow ps`. `node` should run as `nextjs`, not `root`.
4. Restart the container. You should still be signed in.

**Phone**
1. Open the HTTPS Tailscale address and add it to the home screen. Check the icon and the space around the notch.
2. Visit each tab, then turn on airplane mode and reopen the app. Your screens should appear with an offline banner.
3. Tap a few fields. The page should not zoom.

**Your own data**
1. Import one real bank CSV. Check that purchases show as spending. Import it again: nothing should be added.
2. Compare one pay period with a real paystub.

## Running the checks again

`npm test` runs the unit and upgrade tests. After `npm run build`, `npm run test:server` checks security, data and
contrast; both also run in GitHub Actions. `node tests/audit/browser.mjs` and `offline.mjs` need Playwright. Run
`perf.mjs` with nothing else running.
