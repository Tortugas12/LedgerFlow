"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Sun, Moon, Download, Shield, RefreshCw, Check } from "lucide-react";
import { THEMES, type ThemeId, type ThemeMode } from "@/lib/themes";
import { NumericInput } from "@/components/NumericInput";
import { HelpPopover } from "@/components/HelpPopover";

interface SettingsPayload {
  theme: ThemeId;
  themeMode: ThemeMode;
  displayName: string;
  settings: {
    seedPayday: string;
    payFrequency: "weekly" | "biweekly" | "semimonthly" | "monthly";
    periodEndDayOfWeek: number;
    paydayLagDays: number;
    hourlyRate: number;
    otMultiplier: number;
    estimatedTaxRate: number;
    dhAllowanceByYearJson: string;
    startingVacationHrs: number;
    startingSickHrs: number;
    startingCompHrs: number;
    vacationAccrualPerPeriod: number;
    sickAccrualPerPeriod: number;
    cashBuffer: number;
    payoffStrategy: "snowball" | "avalanche";
    monthlyBudget: number;
    shareInHousehold: boolean;
    simplefinStatus: string;
    simplefinLastSyncAt: string | null;
    simplefinConfigured: boolean;
    simplefinMasked: string;
  };
}

interface SettingsViewProps {
  theme: ThemeId;
  themeMode: ThemeMode;
  onThemeChange: (nextTheme: ThemeId, nextMode: ThemeMode) => void;
}

export function SettingsView({ theme, themeMode, onThemeChange }: SettingsViewProps) {
  const [data, setData] = useState<SettingsPayload | null>(null);
  const [simplefinInput, setSimplefinInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  const loadSettings = useCallback(async () => {
    const res = await fetch("/api/settings", { cache: "no-store" });
    if (res.ok) {
      setData(await res.json());
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const showNotice = (msg: string) => {
    setMessage(msg);
    setTimeout(() => setMessage(""), 3500);
  };

  const applyAndSaveTheme = async (nextTheme: ThemeId, nextMode: ThemeMode) => {
    onThemeChange(nextTheme, nextMode);
    await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ theme: nextTheme, themeMode: nextMode }),
    });
    showNotice("Theme saved.");
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setSaving(true);
    try {
      const payload = {
        displayName: data.displayName,
        ...data.settings,
        ...(simplefinInput.trim() ? { simplefinSetupToken: simplefinInput.trim() } : {}),
      };
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        setSimplefinInput("");
        await loadSettings();
        showNotice("Settings saved.");
      } else {
        showNotice("Could not save settings. Check DH JSON format.");
      }
    } finally {
      setSaving(false);
    }
  };

  const clearToken = async () => {
    await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clearSimplefinToken: true }),
    });
    await loadSettings();
    showNotice("SimpleFIN token removed.");
  };

  if (!data) {
    return <div className="lf-card p-8 text-center text-sm text-text-muted">Loading settings...</div>;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-text">Settings</h1>
          <p className="text-xs text-text-muted">Appearance, pay schedule, accruals, bank sync, and privacy.</p>
        </div>
        {message && (
          <span className="rounded-lg bg-positive-soft px-3 py-1.5 text-xs font-medium text-positive">
            {message}
          </span>
        )}
      </div>

      {/* ================= THEME SELECTOR ================= */}
      <div className="lf-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-text">Theme Selector</h2>
            <p className="text-xs text-text-muted">Persisted per user in SQLite with zero flash on load.</p>
          </div>
          <div className="inline-flex rounded-lg border border-border bg-surface-2 p-0.5">
            <button
              type="button"
              onClick={() => applyAndSaveTheme(theme, "light")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                themeMode === "light" ? "bg-surface text-text shadow-sm" : "text-text-muted hover:text-text"
              }`}
            >
              <Sun className="h-3.5 w-3.5" />
              Light
            </button>
            <button
              type="button"
              onClick={() => applyAndSaveTheme(theme, "dark")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                themeMode === "dark" ? "bg-surface text-text shadow-sm" : "text-text-muted hover:text-text"
              }`}
            >
              <Moon className="h-3.5 w-3.5" />
              Dark
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {THEMES.map((t) => {
            const active = theme === t.id;
            const sw = themeMode === "light" ? t.swatches.light : t.swatches.dark;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => applyAndSaveTheme(t.id, themeMode)}
                className={`rounded-xl border p-3.5 text-left transition ${
                  active
                    ? "border-accent bg-positive-soft/40 ring-1 ring-accent"
                    : "border-border bg-surface-2/40 hover:border-text-muted"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-text">
                    {t.name}
                    {t.id === "financial" && (
                      <span className="ml-1.5 text-[10px] font-medium uppercase text-text-muted">Default</span>
                    )}
                  </span>
                  {active && <Check className="h-4 w-4 text-accent" />}
                </div>
                <p className="mt-1 text-[11px] leading-snug text-text-muted">{t.description}</p>
                <div className="mt-2.5 flex items-center gap-1.5">
                  {sw.map((hex, idx) => (
                    <span
                      key={idx}
                      className="h-4 w-7 rounded-sm border border-black/15"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* ================= MAIN SETTINGS FORM ================= */}
      <form onSubmit={handleSaveSettings} className="space-y-5">
        {/* Pay Schedule */}
        <div className="lf-card p-5 space-y-4">
          <div className="flex items-center gap-1.5">
            <h2 className="text-sm font-semibold text-text">Pay Schedule</h2>
            <HelpPopover
              title="Pay Schedule Anchor"
              content="Pay periods reset to Pay Period 1 each calendar year by Period End Date year, anchored from Seed Payday."
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs text-text-muted">Seed Payday / Anchor Date</label>
              <input
                type="date"
                value={data.settings.seedPayday}
                onChange={(e) =>
                  setData({ ...data, settings: { ...data.settings, seedPayday: e.target.value } })
                }
                className="lf-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-text-muted">Frequency</label>
              <select
                value={data.settings.payFrequency}
                onChange={(e) =>
                  setData({
                    ...data,
                    settings: {
                      ...data.settings,
                      payFrequency: e.target.value as SettingsPayload["settings"]["payFrequency"],
                    },
                  })
                }
                className="lf-input"
              >
                <option value="weekly">Weekly</option>
                <option value="biweekly">Bi-weekly</option>
                <option value="semimonthly">Semi-monthly</option>
                <option value="monthly">Monthly</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-text-muted">Period Ending Day</label>
              <select
                value={data.settings.periodEndDayOfWeek}
                onChange={(e) =>
                  setData({
                    ...data,
                    settings: { ...data.settings, periodEndDayOfWeek: Number(e.target.value) },
                  })
                }
                className="lf-input"
              >
                {["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map(
                  (d, idx) => (
                    <option key={d} value={idx}>
                      {d}
                    </option>
                  )
                )}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-text-muted">Payday Lag (Days)</label>
              <NumericInput
                integerOnly
                value={data.settings.paydayLagDays}
                onChange={(v) =>
                  setData({ ...data, settings: { ...data.settings, paydayLagDays: v } })
                }
              />
            </div>
          </div>
        </div>

        {/* Rates & Accruals */}
        <div className="lf-card p-5 space-y-4">
          <h2 className="text-sm font-semibold text-text">Rates &amp; Accruals</h2>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs text-text-muted">Hourly Base Rate ($)</label>
              <NumericInput
                value={data.settings.hourlyRate}
                onChange={(v) => setData({ ...data, settings: { ...data.settings, hourlyRate: v } })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-text-muted">OT Multiplier</label>
              <NumericInput
                value={data.settings.otMultiplier}
                onChange={(v) =>
                  setData({ ...data, settings: { ...data.settings, otMultiplier: v } })
                }
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-text-muted">Est. Tax Rate (0.24 = 24%)</label>
              <NumericInput
                value={data.settings.estimatedTaxRate}
                onChange={(v) =>
                  setData({ ...data, settings: { ...data.settings, estimatedTaxRate: v } })
                }
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-text-muted">Starting Vacation (hrs)</label>
              <NumericInput
                value={data.settings.startingVacationHrs}
                onChange={(v) =>
                  setData({ ...data, settings: { ...data.settings, startingVacationHrs: v } })
                }
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-text-muted">Starting Sick (hrs)</label>
              <NumericInput
                value={data.settings.startingSickHrs}
                onChange={(v) =>
                  setData({ ...data, settings: { ...data.settings, startingSickHrs: v } })
                }
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-text-muted">Starting Comp (hrs)</label>
              <NumericInput
                value={data.settings.startingCompHrs}
                onChange={(v) =>
                  setData({ ...data, settings: { ...data.settings, startingCompHrs: v } })
                }
              />
            </div>
            <div className="col-span-2">
              <label className="mb-1 block text-xs text-text-muted">
                DH Allowance by Year (JSON)
              </label>
              <input
                value={data.settings.dhAllowanceByYearJson}
                onChange={(e) =>
                  setData({
                    ...data,
                    settings: { ...data.settings, dhAllowanceByYearJson: e.target.value },
                  })
                }
                className="lf-input font-mono text-xs"
              />
            </div>
          </div>
        </div>

        {/* Household Privacy & Buffer */}
        <div className="lf-card p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-accent" />
            <h2 className="text-sm font-semibold text-text">Household Privacy &amp; Buffer</h2>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs text-text-muted">Checking Safety Buffer ($)</label>
              <NumericInput
                value={data.settings.cashBuffer}
                onChange={(v) => setData({ ...data, settings: { ...data.settings, cashBuffer: v } })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-text-muted">Monthly Budget ($)</label>
              <NumericInput
                value={data.settings.monthlyBudget}
                onChange={(v) =>
                  setData({ ...data, settings: { ...data.settings, monthlyBudget: v } })
                }
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-text-muted">Payoff Strategy</label>
              <select
                value={data.settings.payoffStrategy}
                onChange={(e) =>
                  setData({
                    ...data,
                    settings: {
                      ...data.settings,
                      payoffStrategy: e.target.value as "snowball" | "avalanche",
                    },
                  })
                }
                className="lf-input"
              >
                <option value="snowball">Snowball (Smallest Balance First)</option>
                <option value="avalanche">Avalanche (Highest APR First)</option>
              </select>
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-text">
            <input
              type="checkbox"
              checked={data.settings.shareInHousehold}
              onChange={(e) =>
                setData({
                  ...data,
                  settings: { ...data.settings, shareInHousehold: e.target.checked },
                })
              }
            />
            Share bank balances, debts &amp; bills in read-only Household Financials (never shares timesheets or pay rates)
          </label>
        </div>

        {/* Bank Sync & Backups */}
        <div className="lf-card p-5 space-y-4">
          <div className="flex items-center gap-2">
            <RefreshCw className="h-4 w-4 text-info" />
            <h2 className="text-sm font-semibold text-text">Bank Sync &amp; Backups</h2>
          </div>
          <div className="space-y-2">
            <label className="block text-xs text-text-muted">
              SimpleFIN Bridge Setup Token (encrypted at rest with AES-256-GCM)
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                type="password"
                value={simplefinInput}
                onChange={(e) => setSimplefinInput(e.target.value)}
                placeholder={
                  data.settings.simplefinConfigured
                    ? `Configured (${data.settings.simplefinMasked}) — paste to replace`
                    : "Paste SimpleFIN setup token"
                }
                className="lf-input flex-1"
              />
              {data.settings.simplefinConfigured && (
                <button type="button" onClick={clearToken} className="lf-btn-secondary text-xs text-negative">
                  Remove
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <a href="/api/export?format=json" className="lf-btn-secondary inline-flex items-center gap-1.5 text-xs">
              <Download className="h-3.5 w-3.5" />
              Export JSON Backup
            </a>
            <a href="/api/export?format=csv" className="lf-btn-secondary inline-flex items-center gap-1.5 text-xs">
              <Download className="h-3.5 w-3.5" />
              Export Transactions CSV
            </a>
          </div>
          <p className="text-[11px] text-text-muted">
            One-time Google Sheets migration: export any sheet tab as CSV/TSV and paste it under{" "}
            <strong className="text-text">Financial → Spend → Import CSV/OFX</strong>.
          </p>
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={saving} className="lf-btn-primary px-6">
            {saving ? "Saving..." : "Save Settings"}
          </button>
        </div>
      </form>
    </div>
  );
}
