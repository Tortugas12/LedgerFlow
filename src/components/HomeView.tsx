"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ArrowRight, Calendar, Clock, Home as HomeIcon, Wallet, TrendingDown, CheckCircle2, Circle } from "lucide-react";
import { ProgressGraphs } from "@/components/ProgressGraphs";
import { HelpPopover } from "@/components/HelpPopover";
import { Modal } from "@/components/Modal";
import { formatCurrency, formatDateShort, formatHours } from "@/lib/format";
import type { HouseholdSummaryPayload } from "@/lib/household";

interface TimesheetSummaryPayload {
  currentPeriod: {
    periodKey: string;
    label: string;
    startDate: string;
    endDate: string;
    payDate: string;
    regHrs: number;
    otHrs: number;
    compEarnedHrs: number;
    grossPay: number;
    estNet: number;
    effectiveNet: number;
    actualNetOverride: number | null;
  } | null;
  balances: {
    vacation: number;
    sick: number;
    comp: number;
    dh: number;
    dhAllowance: number;
    year: number;
  };
}

interface HomeViewProps {
  onJumpToTimesheet: () => void;
}

export function HomeView({ onJumpToTimesheet }: HomeViewProps) {
  const [subTab, setSubTab] = useState<"household" | "timesheet">("household");
  const [household, setHousehold] = useState<HouseholdSummaryPayload | null>(null);
  const [tsSummary, setTsSummary] = useState<TimesheetSummaryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedDebt, setSelectedDebt] = useState<HouseholdSummaryPayload["debts"][number] | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      if (subTab === "household") {
        const res = await fetch("/api/home/household", { cache: "no-store" });
        if (res.ok) setHousehold(await res.json());
      } else {
        const res = await fetch("/api/home/timesheet-summary", { cache: "no-store" });
        if (res.ok) setTsSummary(await res.json());
      }
    } finally {
      setLoading(false);
    }
  }, [subTab]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-text">Home</h1>
          <p className="text-xs text-text-muted">
            {subTab === "household"
              ? "Read-only combined household snapshot — timesheets are never shared."
              : "Your private current pay period summary and leave balances."}
          </p>
        </div>
        <div className="inline-flex rounded-lg border border-border bg-surface p-0.5">
          <button
            type="button"
            onClick={() => setSubTab("household")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
              subTab === "household"
                ? "bg-accent text-accent-text"
                : "text-text-muted hover:text-text"
            }`}
          >
            <HomeIcon className="h-3.5 w-3.5" />
            Household Financials
          </button>
          <button
            type="button"
            onClick={() => setSubTab("timesheet")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
              subTab === "timesheet"
                ? "bg-accent text-accent-text"
                : "text-text-muted hover:text-text"
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            Timesheet Summary
          </button>
        </div>
      </div>

      {loading && (
        <div className="lf-card p-8 text-center text-sm text-text-muted">Loading...</div>
      )}

      {!loading && subTab === "household" && household && (
        <div className="space-y-5">
          {/* Hero KPI Strip */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="lf-card p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-text-muted">Total Debt</span>
                <TrendingDown className="h-4 w-4 text-negative" />
              </div>
              <p className="mt-1.5 text-xl font-bold tabular-nums text-text sm:text-2xl">
                {formatCurrency(household.totalDebt, false)}
              </p>
              <p className="mt-1 text-[11px] text-positive tabular-nums">
                {formatCurrency(household.totalPaidOff, false)} paid off
              </p>
            </div>

            <div className="lf-card p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-text-muted">Net Cash Available</span>
                <Wallet className="h-4 w-4 text-positive" />
              </div>
              <p className="mt-1.5 text-xl font-bold tabular-nums text-text sm:text-2xl">
                {formatCurrency(household.netCashAvailable, false)}
              </p>
              <p className="mt-1 text-[11px] text-text-muted tabular-nums">
                {formatCurrency(household.checkingTotal, false)} chk · {formatCurrency(household.savingsTotal, false)} sav
              </p>
            </div>

            <div className="lf-card p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-text-muted">Next Payday</span>
                <Calendar className="h-4 w-4 text-info" />
              </div>
              <p className="mt-1.5 text-xl font-bold tabular-nums text-text sm:text-2xl">
                {household.nextPayday ? formatDateShort(household.nextPayday) : "—"}
              </p>
              <p className="mt-1 text-[11px] text-text-muted">
                {household.memberCount} household {household.memberCount === 1 ? "member" : "members"}
              </p>
            </div>

            <div className="lf-card p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-text-muted">Monthly Spend</span>
                <HelpPopover
                  title="Household Spend"
                  content="Combined outflow transactions for the current calendar month across opted-in household accounts."
                />
              </div>
              <p className="mt-1.5 text-xl font-bold tabular-nums text-text sm:text-2xl">
                {formatCurrency(household.monthlySpend, false)}
              </p>
              <p className="mt-1 text-[11px] text-text-muted tabular-nums">
                Buffer target: {formatCurrency(household.bufferTotal, false)}
              </p>
            </div>
          </div>

          <ProgressGraphs
            snapshots={household.snapshots}
            debtTitle="Household Debt Progress"
            bankTitle="Household Bank Accounts & Savings"
          />

          {/* Compact Household Debt & Bills Table */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="lf-card overflow-hidden">
              <div className="border-b border-border px-4 py-3">
                <h3 className="text-sm font-semibold text-text">Household Debts</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[380px] text-left text-xs sm:text-sm">
                  <thead className="border-b border-border bg-surface-2 text-[11px] uppercase tracking-wide text-text-muted">
                    <tr>
                      <th className="px-4 py-2 font-medium">Debt</th>
                      <th className="px-3 py-2 text-right font-medium">Balance</th>
                      <th className="px-3 py-2 text-right font-medium">Min</th>
                      <th className="px-4 py-2 text-right font-medium">Progress</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {household.debts.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-6 text-center text-xs text-text-muted">
                          No shared household debts yet.
                        </td>
                      </tr>
                    ) : (
                      household.debts.map((d) => (
                        <tr
                          key={d.id}
                          onClick={() => setSelectedDebt(d)}
                          className="cursor-pointer transition hover:bg-surface-2/60"
                        >
                          <td className="px-4 py-2.5 font-medium text-text">{d.name}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-text">
                            {formatCurrency(d.currentBalance, false)}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-text-muted">
                            {formatCurrency(d.minPayment, false)}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <span className="inline-flex items-center gap-2">
                              <span className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-surface-3 sm:inline-block">
                                <span
                                  className="block h-full rounded-full bg-positive"
                                  style={{ width: `${d.paidOffPct}%` }}
                                />
                              </span>
                              <span className="tabular-nums text-xs font-medium text-positive">
                                {d.paidOffPct}%
                              </span>
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="lf-card overflow-hidden">
              <div className="border-b border-border px-4 py-3">
                <h3 className="text-sm font-semibold text-text">Recurring Household Bills</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[360px] text-left text-xs sm:text-sm">
                  <thead className="border-b border-border bg-surface-2 text-[11px] uppercase tracking-wide text-text-muted">
                    <tr>
                      <th className="px-4 py-2 font-medium">Bill</th>
                      <th className="px-3 py-2 text-right font-medium">Due Day</th>
                      <th className="px-3 py-2 text-right font-medium">Amount</th>
                      <th className="px-4 py-2 text-right font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {household.bills.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-6 text-center text-xs text-text-muted">
                          No recurring bills tracked yet.
                        </td>
                      </tr>
                    ) : (
                      household.bills.map((b) => (
                        <tr key={b.id}>
                          <td className="px-4 py-2.5 font-medium text-text">{b.name}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-text-muted">
                            {b.dueDay}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-text">
                            {formatCurrency(b.amount)}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                b.isPaidCurrentPeriod
                                  ? "bg-positive-soft text-positive"
                                  : "bg-warning-soft text-warning"
                              }`}
                            >
                              {b.isPaidCurrentPeriod ? (
                                <CheckCircle2 className="h-3 w-3" />
                              ) : (
                                <Circle className="h-3 w-3" />
                              )}
                              {b.isPaidCurrentPeriod ? "Paid" : "Due"}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {!loading && subTab === "timesheet" && tsSummary && (
        <div className="space-y-5">
          {tsSummary.currentPeriod ? (
            <>
              <div className="lf-card flex flex-wrap items-center justify-between gap-4 p-5">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                    Current Pay Period (Private)
                  </span>
                  <h2 className="mt-0.5 text-lg font-bold text-text">
                    {tsSummary.currentPeriod.label}
                  </h2>
                  <p className="text-xs text-text-muted">
                    {formatDateShort(tsSummary.currentPeriod.startDate)} –{" "}
                    {formatDateShort(tsSummary.currentPeriod.endDate)} · Pay Date:{" "}
                    {formatDateShort(tsSummary.currentPeriod.payDate)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onJumpToTimesheet}
                  className="lf-btn-primary inline-flex items-center gap-1.5"
                >
                  Edit timesheet
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="lf-card p-4">
                  <span className="text-xs font-medium text-text-muted">Regular Hours</span>
                  <p className="mt-1.5 text-2xl font-bold tabular-nums text-text">
                    {formatHours(tsSummary.currentPeriod.regHrs)}
                  </p>
                </div>
                <div className="lf-card p-4">
                  <span className="text-xs font-medium text-text-muted">Overtime</span>
                  <p className="mt-1.5 text-2xl font-bold tabular-nums text-warning">
                    {formatHours(tsSummary.currentPeriod.otHrs)}
                  </p>
                </div>
                <div className="lf-card p-4">
                  <span className="text-xs font-medium text-text-muted">Comp Saved</span>
                  <p className="mt-1.5 text-2xl font-bold tabular-nums text-info">
                    {formatHours(tsSummary.currentPeriod.compEarnedHrs)}
                  </p>
                </div>
                <div className="lf-card p-4">
                  <span className="text-xs font-medium text-text-muted">
                    {tsSummary.currentPeriod.actualNetOverride !== null ? "Actual Net" : "Est. Gross / Net"}
                  </span>
                  <p className="mt-1.5 text-xl font-bold tabular-nums text-positive sm:text-2xl">
                    {formatCurrency(tsSummary.currentPeriod.effectiveNet, false)}
                  </p>
                  <p className="mt-0.5 text-[11px] tabular-nums text-text-muted">
                    Gross {formatCurrency(tsSummary.currentPeriod.grossPay, false)}
                  </p>
                </div>
              </div>

              <div>
                <h3 className="mb-2.5 text-sm font-semibold text-text">
                  YTD Banked Balances ({tsSummary.balances.year})
                </h3>
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <div className="lf-card p-4">
                    <span className="text-xs font-medium text-text-muted">Vacation</span>
                    <p className="mt-1 text-xl font-bold tabular-nums text-text">
                      {formatHours(tsSummary.balances.vacation)} hrs
                    </p>
                  </div>
                  <div className="lf-card p-4">
                    <span className="text-xs font-medium text-text-muted">Sick</span>
                    <p className="mt-1 text-xl font-bold tabular-nums text-text">
                      {formatHours(tsSummary.balances.sick)} hrs
                    </p>
                  </div>
                  <div className="lf-card p-4">
                    <span className="text-xs font-medium text-text-muted">Comp</span>
                    <p className="mt-1 text-xl font-bold tabular-nums text-text">
                      {formatHours(tsSummary.balances.comp)} hrs
                    </p>
                  </div>
                  <div className="lf-card p-4">
                    <span className="text-xs font-medium text-text-muted">DH (Designated Holiday)</span>
                    <p className="mt-1 text-xl font-bold tabular-nums text-text">
                      {formatHours(tsSummary.balances.dh)} / {formatHours(tsSummary.balances.dhAllowance)} hrs
                    </p>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="lf-card p-6 text-sm text-text-muted">
              No pay periods configured yet. Visit Settings → Pay Schedule.
            </div>
          )}
        </div>
      )}

      {/* Read-only Debt Progress Drawer/Modal */}
      <Modal
        open={Boolean(selectedDebt)}
        onClose={() => setSelectedDebt(null)}
        title={selectedDebt?.name ?? "Debt Details"}
        subtitle="Read-only household progress snapshot"
      >
        {selectedDebt && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg bg-surface-2 p-3">
                <span className="text-xs text-text-muted">Original</span>
                <p className="text-base font-bold tabular-nums text-text">
                  {formatCurrency(selectedDebt.originalBalance)}
                </p>
              </div>
              <div className="rounded-lg bg-surface-2 p-3">
                <span className="text-xs text-text-muted">Remaining</span>
                <p className="text-base font-bold tabular-nums text-negative">
                  {formatCurrency(selectedDebt.currentBalance)}
                </p>
              </div>
            </div>
            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-text-muted">Paid off progress</span>
                <span className="font-semibold tabular-nums text-positive">
                  {selectedDebt.paidOffPct}%
                </span>
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full bg-surface-3">
                <div
                  className="h-full rounded-full bg-positive transition-all"
                  style={{ width: `${selectedDebt.paidOffPct}%` }}
                />
              </div>
            </div>
            <div className="flex items-center justify-between text-xs text-text-muted">
              <span>Min Payment: {formatCurrency(selectedDebt.minPayment)}</span>
              <span>APR: {selectedDebt.apr}%</span>
              <span>Due Day: {selectedDebt.dueDay}</span>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
