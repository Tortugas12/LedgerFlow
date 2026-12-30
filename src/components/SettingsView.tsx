"use client";

import React, { useEffect, useId, useState } from "react";
import { Sun, Moon, Download, Shield, RefreshCw, Check } from "lucide-react";
import { THEMES, type ThemeId, type ThemeMode } from "@/lib/themes";
import { NumericInput } from "@/components/NumericInput";
import { HelpPopover } from "@/components/HelpPopover";
import { Field, LoadState, Segmented, useSave } from "@/components/ui";
import { api, useApi } from "@/lib/client";
import { isRealIsoDate } from "@/lib/dates";
import { formatDateShort, todayIsoDate } from "@/lib/format";
import { findCurrentPayPeriod, findNextPayday, generatePayPeriods, getDhAllowanceForYear } from "@/lib/pay-schedule";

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
  onDisplayNameChange: (displayName: string) => void;
}

export function SettingsView({ theme, themeMode, onThemeChange, onDisplayNameChange }: SettingsViewProps) {
  const { data: loaded, error, reload } = useApi<SettingsPayload>("/api/settings");
  const [data, setData] = useState<SettingsPayload | null>(null);
  const tokenId = useId();
  const [simplefinInput, setSimplefinInput] = useState("");
  const { notice, busy, save } = useSave();

  useEffect(() => setData(loaded), [loaded]);

  const applyAndSaveTheme = (nextTheme: ThemeId, nextMode: ThemeMode) => {
    onThemeChange(nextTheme, nextMode);
    void save(async () => {
      await api("/api/settings", "PATCH", { theme: nextTheme, themeMode: nextMode });
      return "Theme saved.";
    });
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    await save(async () => {
      const token = simplefinInput.trim();
      await api("/api/settings", "PATCH", {
        displayName: data.displayName,
        ...data.settings,
        ...(token ? { simplefinSetupToken: token } : {}),
      });
      setSimplefinInput("");
      onDisplayNameChange(data.displayName.trim());
      await reload();
      return "Settings saved.";
    });
  };

  const clearToken = () => {
    if (!window.confirm("Remove the bank connection? Reconnecting needs a new setup token.")) return;
    void save(async () => {
      await api("/api/settings", "PATCH", { clearSimplefinToken: true });
      await reload();
      return "Bank connection removed.";
    });
  };

  if (!data) {
    return <LoadState error={error} onRetry={reload} />;
  }

  return (
    <div className="space-y-5">
      {notice}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-text">Settings</h1>
          <p className="text-xs text-text-muted">Appearance, pay schedule, accruals, bank sync, and privacy.</p>
        </div>
      </div>

      {/* ================= THEME SELECTOR ================= */}
      <div className="lf-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-text">Theme Selector</h2>
            <p className="text-xs text-text-muted">Saved to your account and used on every device.</p>
          </div>
          <Segmented
            label="Light or dark"
            value={themeMode}
            onChange={(mode) => applyAndSaveTheme(theme, mode)}
            options={[
              { id: "light", label: "Light", icon: Sun },
              { id: "dark", label: "Dark", icon: Moon },
            ]}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {THEMES.map((t) => {
            const active = theme === t.id;
            const sw = themeMode === "light" ? t.swatches.light : t.swatches.dark;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={active}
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
        <div className="lf-card space-y-4 p-5">
          <h2 className="text-sm font-semibold text-text">Profile</h2>
          <Field label="Display Name" className="max-w-sm">
            <input
              required
              maxLength={60}
              value={data.displayName}
              onChange={(e) => setData({ ...data, displayName: e.target.value })}
              className="lf-input"
            />
          </Field>
        </div>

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
            <Field label="Seed Payday / Anchor Date">
              <input
                type="date"
                required
                value={data.settings.seedPayday}
                onChange={(e) => setData({ ...data, settings: { ...data.settings, seedPayday: e.target.value } })}
                className="lf-input"
              />
            </Field>
            <Field label="Frequency">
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
            </Field>
            <Field label="Period Ending Day">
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
                {["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d, idx) => (
                  <option key={d} value={idx}>
                    {d}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Payday Lag (Days)">
              <NumericInput
                integerOnly
                value={data.settings.paydayLagDays}
                onChange={(v) => setData({ ...data, settings: { ...data.settings, paydayLagDays: v } })}
              />
            </Field>
          </div>
          <SchedulePreview settings={data.settings} />
        </div>

        {/* Rates & Accruals */}
        <div className="lf-card p-5 space-y-4">
          <h2 className="text-sm font-semibold text-text">Rates &amp; Accruals</h2>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Field label="Hourly Base Rate ($)">
              <NumericInput
                value={data.settings.hourlyRate}
                onChange={(v) => setData({ ...data, settings: { ...data.settings, hourlyRate: v } })}
              />
            </Field>
            <Field label="OT Multiplier">
              <NumericInput
                value={data.settings.otMultiplier}
                onChange={(v) => setData({ ...data, settings: { ...data.settings, otMultiplier: v } })}
              />
            </Field>
            <Field label="Est. Tax Rate (0.24 = 24%)">
              <NumericInput
                value={data.settings.estimatedTaxRate}
                onChange={(v) => setData({ ...data, settings: { ...data.settings, estimatedTaxRate: v } })}
              />
            </Field>
            <Field label="Starting Vacation (hrs)">
              <NumericInput
                value={data.settings.startingVacationHrs}
                onChange={(v) => setData({ ...data, settings: { ...data.settings, startingVacationHrs: v } })}
              />
            </Field>
            <Field label="Starting Sick (hrs)">
              <NumericInput
                value={data.settings.startingSickHrs}
                onChange={(v) => setData({ ...data, settings: { ...data.settings, startingSickHrs: v } })}
              />
            </Field>
            <Field label="Starting Comp (hrs)">
              <NumericInput
                value={data.settings.startingCompHrs}
                onChange={(v) => setData({ ...data, settings: { ...data.settings, startingCompHrs: v } })}
              />
            </Field>
            <Field label="Vacation Accrual (hrs per period)">
              <NumericInput
                value={data.settings.vacationAccrualPerPeriod}
                onChange={(v) => setData({ ...data, settings: { ...data.settings, vacationAccrualPerPeriod: v } })}
              />
            </Field>
            <Field label="Sick Accrual (hrs per period)">
              <NumericInput
                value={data.settings.sickAccrualPerPeriod}
                onChange={(v) => setData({ ...data, settings: { ...data.settings, sickAccrualPerPeriod: v } })}
              />
            </Field>
          </div>
          <HolidayHours
            json={data.settings.dhAllowanceByYearJson}
            onChange={(dhAllowanceByYearJson) =>
              setData({ ...data, settings: { ...data.settings, dhAllowanceByYearJson } })
            }
          />
        </div>

        {/* Household Privacy & Buffer */}
        <div className="lf-card p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-accent" />
            <h2 className="text-sm font-semibold text-text">Household Privacy &amp; Buffer</h2>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Checking Safety Buffer ($)">
              <NumericInput
                value={data.settings.cashBuffer}
                onChange={(v) => setData({ ...data, settings: { ...data.settings, cashBuffer: v } })}
              />
            </Field>
            <Field label="Monthly Budget ($)">
              <NumericInput
                value={data.settings.monthlyBudget}
                onChange={(v) => setData({ ...data, settings: { ...data.settings, monthlyBudget: v } })}
              />
            </Field>
            <Field label="Payoff Strategy">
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
            </Field>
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
            Share bank balances, debts &amp; bills in read-only Household Financials (never shares timesheets or pay
            rates)
          </label>
        </div>

        {/* Bank Sync & Backups */}
        <div className="lf-card p-5 space-y-4">
          <div className="flex items-center gap-2">
            <RefreshCw className="h-4 w-4 text-info" />
            <h2 className="text-sm font-semibold text-text">Bank Sync &amp; Backups</h2>
          </div>
          <div className="space-y-2">
            <label htmlFor={tokenId} className="block text-xs text-text-muted">
              SimpleFIN Bridge Setup Token (stored encrypted on your server)
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                id={tokenId}
                type="password"
                autoComplete="off"
                value={simplefinInput}
                onChange={(e) => setSimplefinInput(e.target.value)}
                placeholder={
                  data.settings.simplefinConfigured
                    ? `Configured (${data.settings.simplefinMasked}) — paste to replace`
                    : "Paste SimpleFIN setup token"
                }
                className="lf-input min-w-[12rem] flex-1"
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
          <RestoreBackup onRestored={reload} />
          <p className="text-[11px] text-text-muted">
            One-time Google Sheets migration: export any sheet tab as CSV/TSV and paste it under{" "}
            <strong className="text-text">Financial → Spend → Import CSV/OFX</strong>.
          </p>
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={busy} className="lf-btn-primary px-6">
            {busy ? "Saving..." : "Save Settings"}
          </button>
        </div>
      </form>

      <PasswordForm />
    </div>
  );
}

/** Shows what the pay schedule fields mean in real dates, before they are saved. */
function SchedulePreview({ settings }: { settings: SettingsPayload["settings"] }) {
  if (!isRealIsoDate(settings.seedPayday)) return null;
  const today = todayIsoDate();
  const year = Number(today.slice(0, 4));
  const seedYear = Number(settings.seedPayday.slice(0, 4));
  const current = generatePayPeriods(settings, year - 1, year + 1);
  const period = findCurrentPayPeriod(current, today);
  const next = findNextPayday(current, today);
  const seedIsPayday = generatePayPeriods(settings, seedYear - 1, seedYear + 1).some(
    (p) => p.payDate === settings.seedPayday
  );
  return (
    <div className="space-y-1 rounded-lg bg-surface-2 px-3 py-2 text-xs text-text">
      {period && (
        <p>
          Current pay period: {formatDateShort(period.startDate)} – {formatDateShort(period.endDate)}
          {next && <> · Next payday: {formatDateShort(next.payDate)}</>}
        </p>
      )}
      {!seedIsPayday && (
        <p className="text-warning">
          {formatDateShort(settings.seedPayday)} is not a payday with these settings. Adjust the period ending day or
          the payday lag until it is.
        </p>
      )}
    </div>
  );
}

function HolidayHours({ json, onChange }: { json: string; onChange: (json: string) => void }) {
  let hours: Record<string, number> = {};
  try {
    hours = JSON.parse(json) as Record<string, number>;
  } catch {
    // Damaged value from an older version: start over with an empty list.
  }
  const years = Object.keys(hours).sort();
  const nextYear = years.length > 0 ? Number(years[years.length - 1]) + 1 : Number(todayIsoDate().slice(0, 4));
  const set = (year: string | number, value: number) => onChange(JSON.stringify({ ...hours, [year]: value }));

  return (
    <fieldset>
      <legend className="mb-1 text-xs font-medium text-text-muted">DH (Designated Holiday) hours per year</legend>
      <div className="flex flex-wrap items-end gap-3">
        {years.map((year) => (
          <Field key={year} label={year} className="w-20">
            <NumericInput value={hours[year]} onChange={(v) => set(year, v)} />
          </Field>
        ))}
        <button
          type="button"
          onClick={() => set(nextYear, getDhAllowanceForYear(json, nextYear))}
          className="lf-btn-secondary text-xs"
        >
          Add {nextYear}
        </button>
      </div>
    </fieldset>
  );
}

function RestoreBackup({ onRestored }: { onRestored: () => Promise<void> }) {
  const { notice, busy, save } = useSave();
  const id = useId();

  const restore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    const question = `Replace everything in your account with "${file.name}"? Your current debts, bills, transactions and timesheets are deleted. This cannot be undone.`;
    if (window.confirm(question)) {
      await save(async () => {
        const { restored } = await api<{ restored: { transactions: number; debts: number; days: number } }>(
          "/api/restore",
          "POST",
          await file.text()
        );
        await onRestored();
        return `Backup restored: ${restored.transactions} transactions, ${restored.debts} debts and ${restored.days} timesheet days.`;
      });
    }
    input.value = ""; // so the same file can be chosen again
  };

  return (
    <div>
      {notice}
      <label htmlFor={id} className="mb-1 block text-xs text-text-muted">
        Restore Backup (.json) — replaces your current data
      </label>
      <input
        id={id}
        type="file"
        accept=".json,application/json"
        disabled={busy}
        onChange={restore}
        className="block w-full text-xs text-text-muted file:mr-3 file:rounded-lg file:border file:border-solid file:border-border file:bg-surface-2 file:px-3 file:py-2 file:text-xs file:font-medium file:text-text"
      />
    </div>
  );
}

function PasswordForm() {
  const { notice, busy, save } = useSave();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await save(async () => {
      await api("/api/auth/password", "POST", { currentPassword, newPassword });
      return "Password changed. Your other devices are signed out.";
    });
    if (!ok) return;
    setCurrentPassword("");
    setNewPassword("");
  };

  return (
    <form onSubmit={submit} className="lf-card space-y-4 p-5">
      {notice}
      <h2 className="text-sm font-semibold text-text">Password</h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Current Password">
          <input
            required
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="lf-input"
          />
        </Field>
        <Field label="New Password (min 8 characters)">
          <input
            required
            type="password"
            autoComplete="new-password"
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="lf-input"
          />
        </Field>
      </div>
      <div className="flex justify-end">
        <button type="submit" disabled={busy} className="lf-btn-primary px-6">
          Change Password
        </button>
      </div>
    </form>
  );
}
