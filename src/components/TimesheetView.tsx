"use client";

import React, { useEffect, useId, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { NumericInput } from "@/components/NumericInput";
import { HelpPopover } from "@/components/HelpPopover";
import { Modal } from "@/components/Modal";
import { Field, LoadState, Segmented, useSave } from "@/components/ui";
import { api, useApi } from "@/lib/client";
import {
  formatCurrency,
  formatDateMonthDay,
  formatDateShort,
  formatHours,
  formatMonthLabel,
  formatWeekdayShort,
  todayIsoDate,
} from "@/lib/format";

interface TimesheetDay {
  workDate: string;
  regHrs: number;
  otHrs: number;
  sickHrs: number;
  compEarnedHrs: number;
  compUsedHrs: number;
  vacHrs: number;
  dhHrs: number;
  otherHrs: number;
  note: string;
}

interface PeriodData {
  view: "period";
  period: {
    periodKey: string;
    label: string;
    periodEndYear: number;
    periodNumber: number;
    startDate: string;
    endDate: string;
    payDate: string;
    payDateYear: number;
    note: string;
    actualNetOverride: number | null;
  } | null;
  summary: {
    regHrs: number;
    otHrs: number;
    sickHrs: number;
    compEarnedHrs: number;
    compUsedHrs: number;
    vacHrs: number;
    dhHrs: number;
    otherHrs: number;
    totalHrs: number;
    grossPay: number;
    estDeductions: number;
    estNet: number;
    effectiveNet: number;
    actualNetOverride: number | null;
  };
  days: TimesheetDay[];
  balances: {
    vacation: number;
    sick: number;
    comp: number;
    dh: number;
    dhAllowance: number;
    year: number;
  };
  periodOptions: Array<{
    periodKey: string;
    label: string;
    startDate: string;
    endDate: string;
    payDate: string;
  }>;
}

interface MonthlyData {
  view: "monthly";
  month: string;
  totals: { totalHrs: number; regHrs: number; otHrs: number; grossPay: number; effectiveNet: number };
  periods: Array<{
    periodKey: string;
    label: string;
    startDate: string;
    endDate: string;
    payDate: string;
    totalHrs: number;
    grossPay: number;
    effectiveNet: number;
  }>;
}

interface YearlyData {
  view: "yearly";
  year: number;
  w2Totals: {
    grossPay: number;
    effectiveNet: number;
    totalHrs: number;
    regHrs: number;
    otHrs: number;
    sickHrs: number;
    compEarnedHrs: number;
    compUsedHrs: number;
    vacHrs: number;
    dhHrs: number;
  };
  w2Periods: Array<{
    periodKey: string;
    label: string;
    payDate: string;
    grossPay: number;
    effectiveNet: number;
    totalHrs: number;
  }>;
  monthlyBreakdown: Array<{
    month: string;
    monthName: string;
    regHrs: number;
    otHrs: number;
    vacHrs: number;
    sickHrs: number;
    dhHrs: number;
    grossPay: number;
  }>;
  balances: {
    vacation: number;
    sick: number;
    comp: number;
    dh: number;
    dhAllowance: number;
    vacAccrued: number;
    sickAccrued: number;
    vacUsed: number;
    sickUsed: number;
    compEarned: number;
    compUsed: number;
    dhUsed: number;
  };
}

const clampYear = (year: number) => Math.min(2100, Math.max(1970, year));

export function TimesheetView() {
  const [subTab, setSubTab] = useState<"period" | "monthly" | "yearly">("period");
  const [selectedPeriodKey, setSelectedPeriodKey] = useState(""); // empty = the current period
  const [selectedMonth, setSelectedMonth] = useState(() => todayIsoDate().slice(0, 7));
  const [selectedYear, setSelectedYear] = useState(() => Number(todayIsoDate().slice(0, 4)));

  const query =
    subTab === "period"
      ? `view=period${selectedPeriodKey ? `&periodKey=${selectedPeriodKey}` : ""}`
      : subTab === "monthly"
        ? `view=monthly&month=${selectedMonth}`
        : `view=yearly&year=${selectedYear}`;
  const { data, error, reload } = useApi<PeriodData | MonthlyData | YearlyData>(`/api/timesheet?${query}`);
  const periodData = data?.view === "period" ? data : null;
  const monthlyData = data?.view === "monthly" ? data : null;
  const yearlyData = data?.view === "yearly" ? data : null;
  const period = periodData?.period ?? null;
  const { notice, busy, save } = useSave();

  const periodSelectId = useId();
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideVal, setOverrideVal] = useState(0);
  const [overrideNote, setOverrideNote] = useState("");
  const [editingDay, setEditingDay] = useState<TimesheetDay | null>(null);

  // Refill the paystub form when another period, or a newly saved value, arrives.
  useEffect(() => {
    setOverrideVal(period?.actualNetOverride ?? 0);
    setOverrideNote(period?.note ?? "");
  }, [period?.periodKey, period?.actualNetOverride, period?.note]);

  const handleSaveDay = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await save(async () => {
      await api("/api/timesheet", "PATCH", { action: "save_day", ...editingDay });
      await reload();
      return "Day saved.";
    });
    if (ok) setEditingDay(null);
  };

  const handleSaveMeta = (clearOverride = false) =>
    save(async () => {
      await api("/api/timesheet", "PATCH", {
        action: "save_period_meta",
        periodKey: period?.periodKey,
        actualNetOverride: !clearOverride && overrideVal > 0 ? overrideVal : null,
        note: overrideNote,
      });
      await reload();
      return clearOverride ? "Back to the estimate." : "Paystub details saved.";
    });

  const shiftMonth = (delta: number) => {
    const [y, m] = selectedMonth.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
    if (dt.getUTCFullYear() !== clampYear(dt.getUTCFullYear())) return;
    setSelectedMonth(`${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-text">Timesheet</h1>
          <p className="text-xs text-text-muted">Private to your account. Never visible in Household Financials.</p>
        </div>
        <Segmented
          label="Timesheet view"
          value={subTab}
          onChange={setSubTab}
          options={[
            { id: "period", label: "Pay Period" },
            { id: "monthly", label: "monthly" },
            { id: "yearly", label: "yearly" },
          ]}
        />
      </div>

      {notice}
      {data?.view !== subTab && <LoadState error={error} onRetry={reload} />}
      {periodData && !period && (
        <div className="lf-card p-6 text-sm text-text-muted">No pay periods yet. Check Settings → Pay Schedule.</div>
      )}

      {/* ================= PAY PERIOD VIEW ================= */}
      {subTab === "period" && periodData && period && (
        <div className="space-y-4">
          {/* Period Switcher & Pay Summary Bar */}
          <div className="lf-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-[240px]">
                <div className="mb-1 flex items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-text-muted">
                  <label htmlFor={periodSelectId}>Pay Period</label>
                  <HelpPopover
                    title="Pay Period Numbering"
                    content="Pay periods reset to Pay Period 1 each calendar year based on the Period End Date year."
                  />
                </div>
                <select
                  id={periodSelectId}
                  value={period.periodKey}
                  onChange={(e) => setSelectedPeriodKey(e.target.value)}
                  className="lf-input font-semibold"
                >
                  {periodData.periodOptions.map((opt) => (
                    <option key={opt.periodKey} value={opt.periodKey}>
                      {opt.label} ({formatDateMonthDay(opt.startDate)} – {formatDateMonthDay(opt.endDate)})
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-text-muted">
                  Pay Date: <span className="font-medium text-text">{formatDateShort(period.payDate)}</span>
                  {period.payDateYear !== period.periodEndYear && (
                    <span className="ml-2 rounded bg-info-soft px-1.5 py-0.5 text-[10px] font-semibold text-info">
                      Counts in {period.payDateYear} W-2
                    </span>
                  )}
                </p>
              </div>

              <div className="flex flex-wrap gap-4 sm:gap-6">
                <div>
                  <span className="text-[11px] text-text-muted">Gross</span>
                  <p className="text-lg font-bold tabular-nums text-text">
                    {formatCurrency(periodData.summary.grossPay)}
                  </p>
                </div>
                <div>
                  <span className="text-[11px] text-text-muted">Deductions (Est.)</span>
                  <p className="text-lg font-bold tabular-nums text-negative">
                    -{formatCurrency(periodData.summary.estDeductions)}
                  </p>
                </div>
                <div>
                  <span className="text-[11px] text-text-muted">
                    {periodData.summary.actualNetOverride !== null ? "Actual Net" : "Est. Net"}
                  </span>
                  <p className="text-lg font-bold tabular-nums text-positive">
                    {formatCurrency(periodData.summary.effectiveNet)}
                  </p>
                </div>
              </div>
            </div>

            {/* Collapsible Paystub Actual Net Override + Period Note */}
            <div className="mt-3 border-t border-border pt-3">
              <button
                type="button"
                aria-expanded={overrideOpen}
                onClick={() => setOverrideOpen((o) => !o)}
                className="inline-flex items-center gap-1.5 py-1 text-left text-xs font-medium text-accent hover:underline"
              >
                {overrideOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                Paystub Actual Net Override &amp; Period Note
              </button>
              {overrideOpen && (
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Field label="Actual Net Pay ($)">
                    <NumericInput
                      value={overrideVal}
                      onChange={setOverrideVal}
                      placeholder="0"
                      ariaLabel="Actual Net Pay Override"
                    />
                  </Field>
                  <Field label="Period Note" className="sm:col-span-2">
                    <input
                      value={overrideNote}
                      onChange={(e) => setOverrideNote(e.target.value)}
                      placeholder="e.g., Holiday shift differential or retro adjustment"
                      className="lf-input"
                    />
                  </Field>
                  <div className="flex items-center gap-2 sm:col-span-3">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleSaveMeta(false)}
                      className="lf-btn-primary text-xs"
                    >
                      {busy ? "Saving..." : "Save Override & Note"}
                    </button>
                    {period.actualNetOverride !== null && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleSaveMeta(true)}
                        className="lf-btn-secondary text-xs"
                      >
                        Reset to Estimate
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 4-Card Banked Balances Strip */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="lf-card p-3.5">
              <span className="text-xs font-medium text-text-muted">Vacation</span>
              <p className="mt-1 text-xl font-bold tabular-nums text-text">
                {formatHours(periodData.balances.vacation)}{" "}
                <span className="text-xs font-normal text-text-muted">hrs</span>
              </p>
            </div>
            <div className="lf-card p-3.5">
              <span className="text-xs font-medium text-text-muted">Sick</span>
              <p className="mt-1 text-xl font-bold tabular-nums text-text">
                {formatHours(periodData.balances.sick)} <span className="text-xs font-normal text-text-muted">hrs</span>
              </p>
            </div>
            <div className="lf-card p-3.5">
              <span className="text-xs font-medium text-text-muted">Comp</span>
              <p className="mt-1 text-xl font-bold tabular-nums text-info">
                {formatHours(periodData.balances.comp)} <span className="text-xs font-normal text-text-muted">hrs</span>
              </p>
            </div>
            <div className="lf-card p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-text-muted">DH</span>
                <HelpPopover
                  title="Designated Holiday (DH)"
                  content="Holiday hours left this year. Set the yearly allowance in Settings → Rates & Accruals."
                />
              </div>
              <p className="mt-1 text-xl font-bold tabular-nums text-positive">
                {formatHours(periodData.balances.dh)}{" "}
                <span className="text-xs font-normal text-text-muted">
                  / {formatHours(periodData.balances.dhAllowance)} hrs
                </span>
              </p>
            </div>
          </div>

          {/* Columnar Logged Days Table */}
          <div className="lf-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <h3 className="text-sm font-semibold text-text">Logged Days</h3>
              <span className="text-xs text-text-muted">Tap any day to edit</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-xs sm:text-sm">
                <thead className="border-b border-border bg-surface-2 text-[11px] uppercase tracking-wide text-text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Day</th>
                    <th className="px-2.5 py-2.5 text-right font-medium">Reg</th>
                    <th className="px-2.5 py-2.5 text-right font-medium">OT</th>
                    <th className="px-2.5 py-2.5 text-right font-medium">Sick</th>
                    <th className="px-2.5 py-2.5 text-right font-medium">Comp</th>
                    <th className="px-2.5 py-2.5 text-right font-medium">Vac</th>
                    <th className="px-2.5 py-2.5 text-right font-medium">DH/Other</th>
                    <th className="px-4 py-2.5 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {periodData.days.map((d) => {
                    const total = d.regHrs + d.otHrs + d.sickHrs + d.compUsedHrs + d.vacHrs + d.dhHrs + d.otherHrs;
                    const wd = formatWeekdayShort(d.workDate);
                    const isWeekend = wd === "Sat" || wd === "Sun";
                    return (
                      <tr
                        key={d.workDate}
                        onClick={() => setEditingDay({ ...d })}
                        className={`cursor-pointer transition hover:bg-surface-2/80 ${
                          isWeekend ? "bg-surface-2/25" : ""
                        }`}
                      >
                        <td className="whitespace-nowrap px-4 py-1.5 font-medium text-text">
                          {/* The row handles the click; the button makes it reachable by keyboard */}
                          <button type="button" aria-haspopup="dialog" className="rounded py-1 text-left">
                            <span className="mr-1.5 inline-block w-8 text-xs text-text-muted">{wd}</span>
                            {formatDateMonthDay(d.workDate)}
                          </button>
                          {d.note && (
                            <span
                              className="block max-w-[10rem] truncate text-[11px] font-normal text-text-muted"
                              title={d.note}
                            >
                              {d.note}
                            </span>
                          )}
                        </td>
                        <td className="px-2.5 py-2.5 text-right tabular-nums text-text">
                          {d.regHrs > 0 ? formatHours(d.regHrs) : <span className="text-text-muted">—</span>}
                        </td>
                        <td className="px-2.5 py-2.5 text-right tabular-nums text-warning">
                          {d.otHrs > 0 ? formatHours(d.otHrs) : <span className="text-text-muted">—</span>}
                        </td>
                        <td className="px-2.5 py-2.5 text-right tabular-nums text-text">
                          {d.sickHrs > 0 ? formatHours(d.sickHrs) : <span className="text-text-muted">—</span>}
                        </td>
                        <td className="px-2.5 py-2.5 text-right tabular-nums text-info">
                          {d.compEarnedHrs > 0 || d.compUsedHrs > 0 ? (
                            `${d.compEarnedHrs > 0 ? `+${formatHours(d.compEarnedHrs)}` : ""}${
                              d.compUsedHrs > 0 ? ` -${formatHours(d.compUsedHrs)}` : ""
                            }`
                          ) : (
                            <span className="text-text-muted">—</span>
                          )}
                        </td>
                        <td className="px-2.5 py-2.5 text-right tabular-nums text-text">
                          {d.vacHrs > 0 ? formatHours(d.vacHrs) : <span className="text-text-muted">—</span>}
                        </td>
                        <td className="px-2.5 py-2.5 text-right tabular-nums text-text">
                          {d.dhHrs + d.otherHrs > 0 ? (
                            formatHours(d.dhHrs + d.otherHrs)
                          ) : (
                            <span className="text-text-muted">—</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-text">
                          {total > 0 ? formatHours(total) : <span className="text-text-muted">0</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="border-t-2 border-border bg-surface-2 font-semibold text-text">
                  <tr>
                    <td className="px-4 py-2.5">Period Total</td>
                    <td className="px-2.5 py-2.5 text-right tabular-nums">{formatHours(periodData.summary.regHrs)}</td>
                    <td className="px-2.5 py-2.5 text-right tabular-nums">{formatHours(periodData.summary.otHrs)}</td>
                    <td className="px-2.5 py-2.5 text-right tabular-nums">{formatHours(periodData.summary.sickHrs)}</td>
                    <td className="px-2.5 py-2.5 text-right tabular-nums">
                      +{formatHours(periodData.summary.compEarnedHrs)}
                      {periodData.summary.compUsedHrs > 0 && ` -${formatHours(periodData.summary.compUsedHrs)}`}
                    </td>
                    <td className="px-2.5 py-2.5 text-right tabular-nums">{formatHours(periodData.summary.vacHrs)}</td>
                    <td className="px-2.5 py-2.5 text-right tabular-nums">
                      {formatHours(periodData.summary.dhHrs + periodData.summary.otherHrs)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{formatHours(periodData.summary.totalHrs)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================= MONTHLY VIEW ================= */}
      {subTab === "monthly" && monthlyData && (
        <div className="space-y-4">
          <div className="lf-card flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => shiftMonth(-1)}
                className="lf-btn-secondary p-2"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[160px] text-center text-sm font-bold text-text">
                {formatMonthLabel(monthlyData.month)}
              </span>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => shiftMonth(1)}
                className="lf-btn-secondary p-2"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-wrap gap-5 text-sm">
              <div>
                <span className="block text-[11px] text-text-muted">Total Hours</span>
                <span className="font-bold tabular-nums text-text">{formatHours(monthlyData.totals.totalHrs)}</span>
              </div>
              <div>
                <span className="block text-[11px] text-text-muted">Gross</span>
                <span className="font-bold tabular-nums text-text">{formatCurrency(monthlyData.totals.grossPay)}</span>
              </div>
              <div>
                <span className="block text-[11px] text-text-muted">Est. Net</span>
                <span className="font-bold tabular-nums text-positive">
                  {formatCurrency(monthlyData.totals.effectiveNet)}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {monthlyData.periods.map((p) => (
              <button
                key={p.periodKey}
                type="button"
                onClick={() => {
                  setSelectedPeriodKey(p.periodKey);
                  setSubTab("period");
                }}
                className="lf-card p-4 text-left transition hover:border-accent"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-text">{p.label}</h3>
                  <span className="text-xs font-medium text-accent">Open →</span>
                </div>
                <p className="mt-0.5 text-xs text-text-muted">
                  {formatDateMonthDay(p.startDate)} – {formatDateMonthDay(p.endDate)} · Paid{" "}
                  {formatDateShort(p.payDate)}
                </p>
                <div className="mt-3 flex items-center justify-between text-xs tabular-nums">
                  <span className="text-text-muted">{formatHours(p.totalHrs)} hrs</span>
                  <span className="font-semibold text-positive">{formatCurrency(p.effectiveNet)} net</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ================= YEARLY W-2 VIEW ================= */}
      {subTab === "yearly" && yearlyData && (
        <div className="space-y-4">
          <div className="lf-card flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Previous year"
                onClick={() => setSelectedYear((y) => clampYear(y - 1))}
                className="lf-btn-secondary p-2"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[100px] text-center text-base font-bold tabular-nums text-text">
                {yearlyData.year} W-2
              </span>
              <button
                type="button"
                aria-label="Next year"
                onClick={() => setSelectedYear((y) => clampYear(y + 1))}
                className="lf-btn-secondary p-2"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <HelpPopover
                title="W-2 Pay Date Year Rule"
                content="YTD earnings are grouped strictly by Pay Date year. For example, 2026 — Pay Period 27 paid Jan 7, 2027 counts toward 2027 W-2 totals."
              />
            </div>
            <div className="flex flex-wrap gap-5 text-sm">
              <div>
                <span className="block text-[11px] text-text-muted">W-2 Gross YTD</span>
                <span className="font-bold tabular-nums text-text">{formatCurrency(yearlyData.w2Totals.grossPay)}</span>
              </div>
              <div>
                <span className="block text-[11px] text-text-muted">W-2 Net YTD</span>
                <span className="font-bold tabular-nums text-positive">
                  {formatCurrency(yearlyData.w2Totals.effectiveNet)}
                </span>
              </div>
              <div>
                <span className="block text-[11px] text-text-muted">Total Hours</span>
                <span className="font-bold tabular-nums text-text">{formatHours(yearlyData.w2Totals.totalHrs)}</span>
              </div>
            </div>
          </div>

          {/* Full Accrual Cards */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="lf-card p-3.5">
              <span className="text-xs font-medium text-text-muted">Vacation</span>
              <p className="mt-1 text-lg font-bold tabular-nums text-text">
                {formatHours(yearlyData.balances.vacation)} hrs
              </p>
              <p className="text-[11px] text-text-muted">
                +{formatHours(yearlyData.balances.vacAccrued)} accrued · -{formatHours(yearlyData.balances.vacUsed)}{" "}
                used
              </p>
            </div>
            <div className="lf-card p-3.5">
              <span className="text-xs font-medium text-text-muted">Sick</span>
              <p className="mt-1 text-lg font-bold tabular-nums text-text">
                {formatHours(yearlyData.balances.sick)} hrs
              </p>
              <p className="text-[11px] text-text-muted">
                +{formatHours(yearlyData.balances.sickAccrued)} accrued · -{formatHours(yearlyData.balances.sickUsed)}{" "}
                used
              </p>
            </div>
            <div className="lf-card p-3.5">
              <span className="text-xs font-medium text-text-muted">Comp</span>
              <p className="mt-1 text-lg font-bold tabular-nums text-info">
                {formatHours(yearlyData.balances.comp)} hrs
              </p>
              <p className="text-[11px] text-text-muted">
                +{formatHours(yearlyData.balances.compEarned)} earned · -{formatHours(yearlyData.balances.compUsed)}{" "}
                used
              </p>
            </div>
            <div className="lf-card p-3.5">
              <span className="text-xs font-medium text-text-muted">DH (Designated Holiday)</span>
              <p className="mt-1 text-lg font-bold tabular-nums text-positive">
                {formatHours(yearlyData.balances.dh)} / {formatHours(yearlyData.balances.dhAllowance)} hrs
              </p>
              <p className="text-[11px] text-text-muted">
                {formatHours(yearlyData.balances.dhUsed)} used in {yearlyData.year}
              </p>
            </div>
          </div>

          <div className="lf-card overflow-hidden">
            <div className="border-b border-border px-4 py-3">
              <h3 className="text-sm font-semibold text-text">Month-by-Month Hours &amp; Pay ({yearlyData.year})</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] text-left text-xs sm:text-sm">
                <thead className="border-b border-border bg-surface-2 text-[11px] uppercase tracking-wide text-text-muted">
                  <tr>
                    <th className="px-4 py-2 font-medium">Month</th>
                    <th className="px-3 py-2 text-right font-medium">Regular</th>
                    <th className="px-3 py-2 text-right font-medium">Overtime</th>
                    <th className="px-3 py-2 text-right font-medium">Vacation</th>
                    <th className="px-3 py-2 text-right font-medium">Sick</th>
                    <th className="px-3 py-2 text-right font-medium">DH</th>
                    <th className="px-4 py-2 text-right font-medium">Gross Pay</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {yearlyData.monthlyBreakdown.map((m) => (
                    <tr key={m.month}>
                      <td className="px-4 py-2 font-medium text-text">{m.monthName}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatHours(m.regHrs)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatHours(m.otHrs)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatHours(m.vacHrs)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatHours(m.sickHrs)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatHours(m.dhHrs)}</td>
                      <td className="px-4 py-2 text-right font-medium tabular-nums">{formatCurrency(m.grossPay)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Single-Day Edit Popup Modal */}
      <Modal
        open={Boolean(editingDay)}
        onClose={() => setEditingDay(null)}
        title={
          editingDay
            ? `Edit Day — ${formatWeekdayShort(editingDay.workDate)}, ${formatDateShort(editingDay.workDate)}`
            : "Edit Day"
        }
        subtitle="Clear every field to remove the day."
      >
        {editingDay && (
          <form onSubmit={handleSaveDay} className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label="Regular">
                <NumericInput
                  value={editingDay.regHrs}
                  onChange={(v) => setEditingDay({ ...editingDay, regHrs: v })}
                  ariaLabel="Regular hours"
                />
              </Field>
              <Field label="Overtime">
                <NumericInput
                  value={editingDay.otHrs}
                  onChange={(v) => setEditingDay({ ...editingDay, otHrs: v })}
                  ariaLabel="Overtime hours"
                />
              </Field>
              <Field label="Sick">
                <NumericInput
                  value={editingDay.sickHrs}
                  onChange={(v) => setEditingDay({ ...editingDay, sickHrs: v })}
                  ariaLabel="Sick hours"
                />
              </Field>
              <Field label="Vacation">
                <NumericInput
                  value={editingDay.vacHrs}
                  onChange={(v) => setEditingDay({ ...editingDay, vacHrs: v })}
                  ariaLabel="Vacation hours"
                />
              </Field>
              <Field label="Comp Earned">
                <NumericInput
                  value={editingDay.compEarnedHrs}
                  onChange={(v) => setEditingDay({ ...editingDay, compEarnedHrs: v })}
                  ariaLabel="Comp earned hours"
                />
              </Field>
              <Field label="Comp Used">
                <NumericInput
                  value={editingDay.compUsedHrs}
                  onChange={(v) => setEditingDay({ ...editingDay, compUsedHrs: v })}
                  ariaLabel="Comp used hours"
                />
              </Field>
              <Field label="DH">
                <NumericInput
                  value={editingDay.dhHrs}
                  onChange={(v) => setEditingDay({ ...editingDay, dhHrs: v })}
                  ariaLabel="DH hours"
                />
              </Field>
              <Field label="Other">
                <NumericInput
                  value={editingDay.otherHrs}
                  onChange={(v) => setEditingDay({ ...editingDay, otherHrs: v })}
                  ariaLabel="Other hours"
                />
              </Field>
            </div>
            <Field label="Day Note">
              <input
                value={editingDay.note}
                onChange={(e) => setEditingDay({ ...editingDay, note: e.target.value })}
                className="lf-input"
                placeholder="Optional note for this shift"
              />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingDay(null)} className="lf-btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="lf-btn-primary">
                {busy ? "Saving..." : "Save Day"}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
