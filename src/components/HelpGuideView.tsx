"use client";

import React, { useMemo, useState } from "react";
import { Search } from "lucide-react";

const HELP_ARTICLES = [
  {
    category: "Privacy & Security",
    title: "Household Financials vs. Private Timesheet",
    body: "Home → Household Financials aggregates only opted-in bank balances, debts, recurring bills, and monthly spend totals. Your timesheet, logged days, hourly pay rate, paystub notes, and SimpleFIN bank credentials are never shared with other users or the blind Admin Console.",
  },
  {
    category: "Privacy & Security",
    title: "Blind Admin Console",
    body: "The Admin Console is protected by a separate Admin password and only exposes account lifecycle actions (create, edit, deactivate, reset password, delete). It strictly returns zero financial or timesheet data for any user.",
  },
  {
    category: "Timesheet",
    title: "Pay Period Numbering & Yearly Reset",
    body: "Pay periods always use human-friendly labels (such as '2026 — Pay Period 27') and reset to Pay Period 1 every calendar year based on the Period End Date year.",
  },
  {
    category: "Timesheet",
    title: "W-2 Pay Date Year Grouping",
    body: "Yearly W-2 totals are grouped by Pay Date calendar year rather than Period End Date. For example, 2026 — Pay Period 27 paid on January 7, 2027 counts in your 2027 W-2 earnings.",
  },
  {
    category: "Timesheet",
    title: "DH (Designated Holiday) Allowance",
    body: "DH allowances are configurable per year in Settings → Rates & Accruals. By default, 2026 provides 8.0 hours and 2027+ provides 16.0 hours.",
  },
  {
    category: "Snowball",
    title: "Snowball vs. Avalanche Waterfall",
    body: "Snowball targets the smallest remaining debt balance first for quick wins. Avalanche targets the highest APR first to minimize interest paid. Both automatically roll over freed minimum payments as debts reach $0.",
  },
  {
    category: "Bank Sync & Imports",
    title: "SimpleFIN Bridge & CSV/OFX Import",
    body: "SimpleFIN Bridge setup tokens are encrypted at rest with AES-256-GCM using LEDGERFLOW_ENCRYPTION_KEY. You can also import CSV, TSV (including Google Sheets exports), or OFX files locally with zero external bank connection.",
  },
  {
    category: "Offline PWA",
    title: "Offline Viewing over Tailscale",
    body: "Install LedgerFlow to your phone or desktop home screen. Static assets and recent read-only GET snapshots are cached locally so you can view balances offline; changes require reaching your Unraid server over Tailscale.",
  },
  {
    category: "Input Rules",
    title: "Numeric Fields & Sticky Zero Fix",
    body: "All numeric fields avoid browser up/down spinner arrows and display zero values as a muted placeholder '0' so typing immediately replaces zero without creating '80' when you meant '8'. Non-zero values auto-select on focus.",
  },
];

export function HelpGuideView() {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return HELP_ARTICLES;
    return HELP_ARTICLES.filter(
      (a) =>
        a.title.toLowerCase().includes(q) ||
        a.body.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q)
    );
  }, [query]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-text">Help &amp; Guide</h1>
        <p className="text-xs text-text-muted">Searchable reference for LedgerFlow features, privacy rules, and Unraid self-hosting.</p>
      </div>

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search help topics..."
          className="lf-input pl-9"
        />
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {filtered.map((item) => (
          <div key={item.title} className="lf-card p-4">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-accent">
              {item.category}
            </span>
            <h3 className="mt-1 text-sm font-semibold text-text">{item.title}</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-text-muted">{item.body}</p>
          </div>
        ))}
        {filtered.length === 0 && (
          <div className="lf-card col-span-full p-6 text-center text-sm text-text-muted">
            No help topics matched &ldquo;{query}&rdquo;.
          </div>
        )}
      </div>
    </div>
  );
}
