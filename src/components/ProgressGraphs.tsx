"use client";

import React, { useMemo, useState } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { HelpPopover } from "@/components/HelpPopover";
import { computeRangeDelta, filterSnapshotsByRange, type ChartRange, type SnapshotPoint } from "@/lib/charts";
import { formatCurrency, formatCurrencyCompact, formatDateMonthDay, todayIsoDate } from "@/lib/format";

const RANGES: Array<{ id: ChartRange; label: string }> = [
  { id: "YTD", label: "YTD" },
  { id: "1Y", label: "1 Year" },
  { id: "3Y", label: "3 Year" },
  { id: "5Y", label: "5 Year" },
  { id: "ALL", label: "Cumulative" },
];

interface ProgressGraphsProps {
  snapshots: SnapshotPoint[];
  debtTitle: string;
  bankTitle: string;
}

export function ProgressGraphs({ snapshots, debtTitle, bankTitle }: ProgressGraphsProps) {
  const [range, setRange] = useState<ChartRange>("YTD");

  const filtered = useMemo(
    () => filterSnapshotsByRange(snapshots, range, todayIsoDate()),
    [snapshots, range]
  );

  const debtDelta = useMemo(
    () => computeRangeDelta(filtered.map((p) => p.debtTotal)),
    [filtered]
  );

  const cashDelta = useMemo(
    () => computeRangeDelta(filtered.map((p) => p.checkingTotal + p.savingsTotal)),
    [filtered]
  );

  const chartData = useMemo(
    () =>
      filtered.map((p) => ({
        date: p.snapshotDate,
        label: formatDateMonthDay(p.snapshotDate),
        debt: p.debtTotal,
        checking: p.checkingTotal,
        savings: p.savingsTotal,
      })),
    [filtered]
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex flex-wrap rounded-lg border border-border bg-surface p-0.5">
          {RANGES.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setRange(r.id)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                range === r.id
                  ? "bg-accent text-accent-text"
                  : "text-text-muted hover:text-text"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Debt Progress Card */}
        <div className="lf-card p-4">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5">
                <h3 className="text-sm font-semibold text-text">{debtTitle}</h3>
                <HelpPopover
                  title="Debt Progress"
                  content="Tracks combined remaining debt over time. A negative delta means debt is going down."
                />
              </div>
              <p className="mt-0.5 text-xs text-text-muted">
                Range change:{" "}
                <span
                  className={`font-semibold tabular-nums ${
                    debtDelta.delta <= 0 ? "text-positive" : "text-negative"
                  }`}
                >
                  {debtDelta.delta > 0 ? "+" : ""}
                  {formatCurrency(debtDelta.delta)} ({debtDelta.pct > 0 ? "+" : ""}
                  {debtDelta.pct}%)
                </span>
              </p>
            </div>
          </div>
          <div className="h-56 w-full">
            {chartData.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-text-muted">
                No debt snapshots recorded yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="lfDebtFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--chart-3)" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="var(--chart-3)" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" strokeOpacity={0.5} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: "var(--text-muted)", fontSize: 11 }}
                    axisLine={{ stroke: "var(--border)" }}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={(v) => formatCurrencyCompact(Number(v))}
                    tick={{ fill: "var(--text-muted)", fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={52}
                  />
                  <Tooltip
                    formatter={(val) => [formatCurrency(Number(val)), "Debt"]}
                    contentStyle={{
                      backgroundColor: "var(--surface)",
                      borderColor: "var(--border)",
                      borderRadius: "8px",
                      fontSize: "12px",
                      color: "var(--text)",
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="debt"
                    stroke="var(--chart-3)"
                    strokeWidth={2}
                    fill="url(#lfDebtFill)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Bank Accounts & Savings Card */}
        <div className="lf-card p-4">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5">
                <h3 className="text-sm font-semibold text-text">{bankTitle}</h3>
                <HelpPopover
                  title="Bank Accounts & Savings"
                  content="Stacked Checking and Savings balances across the selected period."
                />
              </div>
              <p className="mt-0.5 text-xs text-text-muted">
                Range change:{" "}
                <span
                  className={`font-semibold tabular-nums ${
                    cashDelta.delta >= 0 ? "text-positive" : "text-negative"
                  }`}
                >
                  {cashDelta.delta >= 0 ? "+" : ""}
                  {formatCurrency(cashDelta.delta)} ({cashDelta.pct >= 0 ? "+" : ""}
                  {cashDelta.pct}%)
                </span>
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-text-muted">
              <span className="flex items-center gap-1">
                <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: "var(--chart-2)" }} />
                Checking
              </span>
              <span className="flex items-center gap-1">
                <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: "var(--chart-1)" }} />
                Savings
              </span>
            </div>
          </div>
          <div className="h-56 w-full">
            {chartData.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-text-muted">
                No bank snapshots recorded yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="lfCheckFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--chart-2)" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="var(--chart-2)" stopOpacity={0.04} />
                    </linearGradient>
                    <linearGradient id="lfSaveFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--chart-1)" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="var(--chart-1)" stopOpacity={0.04} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" strokeOpacity={0.5} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: "var(--text-muted)", fontSize: 11 }}
                    axisLine={{ stroke: "var(--border)" }}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={(v) => formatCurrencyCompact(Number(v))}
                    tick={{ fill: "var(--text-muted)", fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={52}
                  />
                  <Tooltip
                    formatter={(val, name) => [
                      formatCurrency(Number(val)),
                      name === "checking" ? "Checking" : "Savings",
                    ]}
                    contentStyle={{
                      backgroundColor: "var(--surface)",
                      borderColor: "var(--border)",
                      borderRadius: "8px",
                      fontSize: "12px",
                      color: "var(--text)",
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="checking"
                    stackId="cash"
                    stroke="var(--chart-2)"
                    strokeWidth={2}
                    fill="url(#lfCheckFill)"
                  />
                  <Area
                    type="monotone"
                    dataKey="savings"
                    stackId="cash"
                    stroke="var(--chart-1)"
                    strokeWidth={2}
                    fill="url(#lfSaveFill)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
