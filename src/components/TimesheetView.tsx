"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { NumericInput } from "@/components/NumericInput";
import { HelpPopover } from "@/components/HelpPopover";
import { Modal } from "@/components/Modal";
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

export function TimesheetView() {
  const [subTab, setSubTab] = useState<"period" | "monthly" | "yearly">("period");
  const [selectedPeriodKey, setSelectedPeriodKey] = useState<string>("");
  const [selectedMonth, setSelectedMonth] = useState<string>(() => todayIsoDate().slice(0, 7));
  const [selectedYear, setSelectedYear] = useState<number>(() => Number(todayIsoDate().slice(0, 4)));

  const [periodData, setPeriodData] = useState<PeriodData | null>(null);
  const [monthlyData, setMonthlyData] = useState<MonthlyData | null>(null);
  const [yearlyData, setYearlyData] = useState<YearlyData | null>(null);
  const [loading, setLoading] = useState(true);

  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideVal, setOverrideVal] = useState(0);
  const [overrideNote, setOverrideNote] = useState("");
  const [savingMeta, setSavingMeta] = useState(false);

  const [editingDay, setEditingDay] = useState<TimesheetDay | null>(null);
  const [savingDay, setSavingDay] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ view: subTab });
      if (subTab === "period" && selectedPeriodKey) qs.set("periodKey", selectedPeriodKey);
      if (subTab === "monthly") qs.set("month", selectedMonth);
      if (subTab === "yearly") qs.set("year", String(selectedYear));

      const res = await fetch(`/api/timesheet?${qs.toString()}`, { cache: "no-store" });
      if (!res.ok) return;
      const json = await res.json();
      if (subTab === "period") {
        setPeriodData(json);
        if (json.period) {
          if (!selectedPeriodKey) setSelectedPeriodKey(json.period.periodKey);
          setOverrideVal(json.period.actualNetOverride ?? 0);
          setOverrideNote(json.period.note ?? "");
        }
      } else if (subTab === "monthly") {
        setMonthlyData(json);
      } else {
        setYearlyData(json);
      }
    } finally {
      setLoading(false);
    }
  }, [subTab, selectedPeriodKey, selectedMonth, selectedYear]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveDay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDay || !periodData?.period) return;
    setSavingDay(true);
    try {
      const res = await fetch("/api/timesheet", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_day",
          periodKey: periodData.period.periodKey,
          ...editingDay,
        }),
      });
      if (res.ok) {
        setEditingDay(null);
        await loadData();
      }
    } finally {
      setSavingDay(false);
    }
  };

  const handleSaveMeta = async (clearOverride = false) => {
    if (!periodData?.period) return;
    setSavingMeta(true);
    try {
      const res = await fetch("/api/timesheet", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_period_meta",
          periodKey: periodData.period.periodKey,
          periodEndYear: periodData.period.periodEndYear,
          periodNumber: periodData.period.periodNumber,
          startDate: periodData.period.startDate,
          endDate: periodData.period.endDate,
          payDate: periodData.period.payDate,
          payDateYear: periodData.period.payDateYear,
          actualNetOverride: clearOverride ? null : overrideVal > 0 ? overrideVal : null,
          note: overrideNote,
        }),
      });
      if (res.ok) {
        if (clearOverride) setOverrideVal(0);
        await loadData();
      }
    } finally {
      setSavingMeta(false);
    }
  };

  const shiftMonth = (delta: number) => {
    const [y, m] = selectedMonth.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
    setSelectedMonth(`${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-text">Timesheet</h1>
          <p className="text-xs text-text-muted">Private to your account. Never visible in Household Financials.</p>
        </div>
        <div className="inline-flex rounded-lg border border-border bg-surface p-0.5">
          {(["period", "monthly", "yearly"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setSubTab(tab)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold capitalize transition ${
                subTab === tab ? "bg-accent text-accent-text" : "text-text-muted hover:text-text"
              }`}
            >
              {tab === "period" ? "Pay Period" : tab}
            </button>
          ))}
        </div>
      </div>

      {loading && <div className="lf-card p-8 text-center text-sm text-text-muted">Loading timesheet...</div>}

      {/* ================= PAY PERIOD VIEW ================= */}
      {!loading && subTab === "period" && periodData?.period && (
        <div className="space-y-4">
          {/* Period Switcher & Pay Summary Bar */}
          <div className="lf-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-[240px]">
                <label className="mb-1 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-text-muted">
                  Pay Period
                  <HelpPopover
                    title="Pay Period Numbering"
                    content="Pay periods reset to Pay Period 1 each calendar year based on the Period End Date year."
                  />
                </label>
                <select
                  value={periodData.period.periodKey}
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
                  Pay Date: <span className="font-medium text-text">{formatDateShort(periodData.period.payDate)}</span>
                  {periodData.period.payDateYear !== periodData.period.periodEndYear && (
                    <span className="ml-2 rounded bg-info-soft px-1.5 py-0.5 text-[10px] font-semibold text-info">
                      Counts in {periodData.period.payDateYear} W-2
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
                onClick={() => setOverrideOpen((o) => !o)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline"
              >
                {overrideOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                Paystub Actual Net Override &amp; Period Note
              </button>
              {overrideOpen && (
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs text-text-muted">Actual Net Pay ($)</label>
                    <NumericInput
                      value={overrideVal}
                      onChange={setOverrideVal}
                      placeholder="0"
                      ariaLabel="Actual Net Pay Override"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs text-text-muted">Period Note</label>
                    <input
                      value={overrideNote}
                      onChange={(e) => setOverrideNote(e.target.value)}
                      placeholder="e.g., Holiday shift differential or retro adjustment"
                      className="lf-input"
                    />
                  </div>
                  <div className="flex items-center gap-2 sm:col-span-3">
                    <button
                      type="button"
                      disabled={savingMeta}
                      onClick={() => handleSaveMeta(false)}
                      className="lf-btn-primary text-xs"
                    >
                      {savingMeta ? "Saving..." : "Save Override & Note"}
                    </button>
                    {periodData.period.actualNetOverride !== null && (
                      <button
                        type="button"
                        disabled={savingMeta}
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
                {formatHours(periodData.balances.vacation)} <span className="text-xs font-normal text-text-muted">hrs</span>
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
                  content="Year-based allowance (e.g., 8.0 hrs in 2026, 16.0 hrs in 2027+). Adjust in Settings → Rates & Accruals."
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
                    <th className="px-2.5 py-2.5 text-right font-medium">Other</th>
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
                        <td className="px-4 py-2.5 font-medium text-text whitespace-nowrap">
                          <span className="mr-1.5 inline-block w-8 text-xs text-text-muted">{wd}</span>
                          {formatDateMonthDay(d.workDate)}
                        </td>
                        <td className="px-2.5 py-2.5 text-right tabular-nums text-text">
                          {d.regHrs > 0 ? formatHours(d.regHrs) : <span className="text-text-muted/40">—</span>}
                        </td>
                        <td className="px-2.5 py-2.5 text-right tabular-nums text-warning">
                          {d.otHrs > 0 ? formatHours(d.otHrs) : <span className="text-text-muted/40">—</span>}
                        </td>
                        <td className="px-2.5 py-2.5 text-right tabular-nums text-text">
                          {d.sickHrs > 0 ? formatHours(d.sickHrs) : <span className="text-text-muted/40">—</span>}
                        </td>
                        <td className="px-2.5 py-2.5 text-right tabular-nums text-info">
                          {d.compEarnedHrs > 0 || d.compUsedHrs > 0 ? (
                            `${d.compEarnedHrs > 0 ? `+${formatHours(d.compEarnedHrs)}` : ""}${
                              d.compUsedHrs > 0 ? ` -${formatHours(d.compUsedHrs)}` : ""
                            }`
                          ) : (
                            <span className="text-text-muted/40">—</span>
                          )}
                        </td>
                        <td className="px-2.5 py-2.5 text-right tabular-nums text-text">
                          {d.vacHrs > 0 ? formatHours(d.vacHrs) : <span className="text-text-muted/40">—</span>}
                        </td>
                        <td className="px-2.5 py-2.5 text-right tabular-nums text-text">
                          {d.dhHrs + d.otherHrs > 0 ? (
                            formatHours(d.dhHrs + d.otherHrs)
                          ) : (
                            <span className="text-text-muted/40">—</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-text">
                          {total > 0 ? formatHours(total) : <span className="text-text-muted/40">0</span>}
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
      {!loading && subTab === "monthly" && monthlyData && (
        <div className="space-y-4">
          <div className="lf-card flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => shiftMonth(-1)} className="lf-btn-secondary p-2">
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[160px] text-center text-sm font-bold text-text">
                {formatMonthLabel(monthlyData.month)}
              </span>
              <button type="button" onClick={() => shiftMonth(1)} className="lf-btn-secondary p-2">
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
                <span className="font-bold tabular-nums text-positive">{formatCurrency(monthlyData.totals.effectiveNet)}</span>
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
                  {formatDateMonthDay(p.startDate)} – {formatDateMonthDay(p.endDate)} · Paid {formatDateShort(p.payDate)}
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
      {!loading && subTab === "yearly" && yearlyData && (
        <div className="space-y-4">
          <div className="lf-card flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedYear((y) => y - 1)}
                className="lf-btn-secondary p-2"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[100px] text-center text-base font-bold tabular-nums text-text">
                {yearlyData.year} W-2
              </span>
              <button
                type="button"
                onClick={() => setSelectedYear((y) => y + 1)}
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
                <span className="font-bold tabular-nums text-positive">{formatCurrency(yearlyData.w2Totals.effectiveNet)}</span>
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
              <p className="mt-1 text-lg font-bold tabular-nums text-text">{formatHours(yearlyData.balances.vacation)} hrs</p>
              <p className="text-[11px] text-text-muted">+{formatHours(yearlyData.balances.vacAccrued)} accrued · -{formatHours(yearlyData.balances.vacUsed)} used</p>
            </div>
            <div className="lf-card p-3.5">
              <span className="text-xs font-medium text-text-muted">Sick</span>
              <p className="mt-1 text-lg font-bold tabular-nums text-text">{formatHours(yearlyData.balances.sick)} hrs</p>
              <p className="text-[11px] text-text-muted">+{formatHours(yearlyData.balances.sickAccrued)} accrued · -{formatHours(yearlyData.balances.sickUsed)} used</p>
            </div>
            <div className="lf-card p-3.5">
              <span className="text-xs font-medium text-text-muted">Comp</span>
              <p className="mt-1 text-lg font-bold tabular-nums text-info">{formatHours(yearlyData.balances.comp)} hrs</p>
              <p className="text-[11px] text-text-muted">+{formatHours(yearlyData.balances.compEarned)} earned · -{formatHours(yearlyData.balances.compUsed)} used</p>
            </div>
            <div className="lf-card p-3.5">
              <span className="text-xs font-medium text-text-muted">DH (Designated Holiday)</span>
              <p className="mt-1 text-lg font-bold tabular-nums text-positive">
                {formatHours(yearlyData.balances.dh)} / {formatHours(yearlyData.balances.dhAllowance)} hrs
              </p>
              <p className="text-[11px] text-text-muted">{formatHours(yearlyData.balances.dhUsed)} used in {yearlyData.year}</p>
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
        title={editingDay ? `Edit Day — ${formatWeekdayShort(editingDay.workDate)}, ${formatDateShort(editingDay.workDate)}` : "Edit Day"}
        subtitle="Zeros display as muted placeholders — type directly to replace."
      >
        {editingDay && (
          <form onSubmit={handleSaveDay} className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-text-muted">Regular</label>
                <NumericInput
                  value={editingDay.regHrs}
                  onChange={(v) => setEditingDay({ ...editingDay, regHrs: v })}
                  ariaLabel="Regular hours"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-muted">Overtime</label>
                <NumericInput
                  value={editingDay.otHrs}
                  onChange={(v) => setEditingDay({ ...editingDay, otHrs: v })}
                  ariaLabel="Overtime hours"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-muted">Sick</label>
                <NumericInput
                  value={editingDay.sickHrs}
                  onChange={(v) => setEditingDay({ ...editingDay, sickHrs: v })}
                  ariaLabel="Sick hours"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-muted">Vacation</label>
                <NumericInput
                  value={editingDay.vacHrs}
                  onChange={(v) => setEditingDay({ ...editingDay, vacHrs: v })}
                  ariaLabel="Vacation hours"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-muted">Comp Earned</label>
                <NumericInput
                  value={editingDay.compEarnedHrs}
                  onChange={(v) => setEditingDay({ ...editingDay, compEarnedHrs: v })}
                  ariaLabel="Comp earned hours"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-muted">Comp Used</label>
                <NumericInput
                  value={editingDay.compUsedHrs}
                  onChange={(v) => setEditingDay({ ...editingDay, compUsedHrs: v })}
                  ariaLabel="Comp used hours"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-muted">DH</label>
                <NumericInput
                  value={editingDay.dhHrs}
                  onChange={(v) => setEditingDay({ ...editingDay, dhHrs: v })}
                  ariaLabel="DH hours"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-muted">Other</label>
                <NumericInput
                  value={editingDay.otherHrs}
                  onChange={(v) => setEditingDay({ ...editingDay, otherHrs: v })}
                  ariaLabel="Other hours"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-text-muted">Day Note</label>
              <input
                value={editingDay.note}
                onChange={(e) => setEditingDay({ ...editingDay, note: e.target.value })}
                className="lf-input"
                placeholder="Optional note for this shift"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingDay(null)} className="lf-btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={savingDay} className="lf-btn-primary">
                {savingDay ? "Saving..." : "Save Day"}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
