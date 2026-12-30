"use client";

import React, { useMemo, useState } from "react";
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import { DollarSign } from "lucide-react";
import { HelpPopover } from "@/components/HelpPopover";
import { Modal } from "@/components/Modal";
import { NumericInput } from "@/components/NumericInput";
import { chartTick, chartTooltipStyle, Field, LoadState, useSave } from "@/components/ui";
import type { DebtItem, FinancialSummary } from "@/components/financial-types";
import { api, useApi } from "@/lib/client";
import { formatCurrency, formatCurrencyCompact, formatDateShort, todayIsoDate } from "@/lib/format";
import { calculateSnowballPlan, projectPayoff } from "@/lib/snowball";

export function SnowballTab() {
  const { data: summary, error, reload } = useApi<FinancialSummary>("/api/financial/summary");
  const { notice, busy, save } = useSave();
  const [extra, setExtra] = useState(250);
  const [payDebt, setPayDebt] = useState<DebtItem | null>(null);
  const [payAmount, setPayAmount] = useState(0);
  const [payDate, setPayDate] = useState(todayIsoDate);
  const [payNote, setPayNote] = useState("");

  const plan = useMemo(
    () =>
      summary &&
      calculateSnowballPlan(summary.debts, summary.kpis.checkingTotal, summary.kpis.cashBuffer, summary.kpis.strategy),
    [summary]
  );
  const projection = useMemo(
    () => summary && projectPayoff(summary.debts, extra, summary.kpis.strategy, todayIsoDate()),
    [summary, extra]
  );
  if (!summary || !plan || !projection) return <LoadState error={error} onRetry={reload} />;

  const logPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payDebt) return;
    const ok = await save(async () => {
      await api(`/api/financial/debts/${payDebt.id}/payments`, "POST", {
        amount: payAmount,
        paymentDate: payDate,
        note: payNote,
      });
      await reload();
      return "Payment logged.";
    });
    if (!ok) return;
    setPayDebt(null);
    setPayNote("");
  };

  return (
    <div className="space-y-5">
      {notice}
      {/* Next Paycheck Preview Banner */}
      <div className="lf-card p-5">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-accent">
            Next Paycheck Preview ({summary.kpis.strategy})
          </span>
          <HelpPopover
            title="Extra Snowball Pool"
            content="Checking and cash you have now, minus your safety buffer and all minimum debt payments. The next paycheck itself is not added."
          />
        </div>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div>
            <span className="text-xs text-text-muted">Payday</span>
            <p className="text-lg font-bold tabular-nums text-text">
              {summary.kpis.nextPayday ? formatDateShort(summary.kpis.nextPayday) : "—"}
            </p>
          </div>
          <div>
            <span className="text-xs text-text-muted">Cash Available</span>
            <p className="text-lg font-bold tabular-nums text-text">{formatCurrency(plan.cashAvailable)}</p>
          </div>
          <div>
            <span className="text-xs text-text-muted">Buffer</span>
            <p className="text-lg font-bold tabular-nums text-warning">{formatCurrency(plan.buffer)}</p>
          </div>
          <div>
            <span className="text-xs text-text-muted">Extra Snowball Pool</span>
            <p className="text-lg font-bold tabular-nums text-positive">{formatCurrency(plan.extraPool)}</p>
          </div>
        </div>
      </div>

      {/* Snowball Table */}
      <div className="lf-card overflow-hidden">
        <div className="border-b border-border px-4 py-3">
          <h3 className="text-sm font-semibold text-text">Payoff Priority Table</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs sm:text-sm">
            <thead className="border-b border-border bg-surface-2 text-[11px] uppercase tracking-wide text-text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">Debt</th>
                <th className="px-3 py-2.5 text-right font-medium">Total</th>
                <th className="px-3 py-2.5 text-right font-medium">Min Payment</th>
                <th className="px-3 py-2.5 text-right font-medium">Suggested</th>
                <th className="px-3 py-2.5 text-right font-medium">Remaining</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {plan.rows.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-xs text-text-muted">
                    No debts to pay off. Add one under Summary.
                  </td>
                </tr>
              )}
              {plan.rows.map((row) => {
                const sourceDebt = summary.debts.find((d) => d.id === row.debtId);
                return (
                  <tr key={row.debtId}>
                    <td className="px-4 py-2.5 font-medium text-text">{row.name}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatCurrency(row.total)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-text-muted">
                      {formatCurrency(row.minPayment)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-bold tabular-nums text-positive">
                      {formatCurrency(row.suggestedPayment)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {formatCurrency(row.remainingAfterSuggested)}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                          row.status === "paid_off"
                            ? "bg-positive-soft text-positive"
                            : row.status === "target"
                              ? "bg-info-soft text-info"
                              : "bg-surface-3 text-text-muted"
                        }`}
                      >
                        {row.status === "paid_off"
                          ? row.total > 0
                            ? "Pays it off"
                            : "Paid Off"
                          : row.status === "target"
                            ? "Target"
                            : "Minimum"}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {sourceDebt && sourceDebt.currentBalance > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setPayDebt(sourceDebt);
                            setPayAmount(Math.min(row.suggestedPayment, sourceDebt.currentBalance));
                            setPayDate(todayIsoDate());
                          }}
                          aria-label={`Log Payment for ${row.name}`}
                          className="lf-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs"
                        >
                          <DollarSign className="h-3 w-3" />
                          Log Payment
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Built-in Payoff Projection */}
      <div className="lf-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-text">Payoff Projection</h3>
            <p className="text-xs text-text-muted">Drag the slider to test extra monthly payments above minimums.</p>
          </div>
          <div className="flex flex-wrap gap-5 text-right">
            <div>
              <span className="block text-[11px] text-text-muted">Debt-Free Date</span>
              <span className={`text-base font-bold ${projection.paidOff ? "text-positive" : "text-negative"}`}>
                {!projection.paidOff
                  ? "Not within 30 years"
                  : summary.kpis.totalDebt === 0
                    ? "Debt-free now"
                    : formatDateShort(projection.debtFreeDate)}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-text-muted">Total Interest</span>
              <span className="text-base font-bold tabular-nums text-negative">
                {projection.paidOff ? formatCurrency(projection.totalInterestPaid, false) : "—"}
              </span>
            </div>
          </div>
        </div>

        {!projection.paidOff && (
          <p className="rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning">
            At this pace the interest outgrows the payments, so the debt never clears. Add more each month.
          </p>
        )}
        <div className="flex items-center gap-4">
          <span className="text-xs font-medium text-text-muted whitespace-nowrap">
            Extra / month: <strong className="text-text tabular-nums">{formatCurrency(extra, false)}</strong>
          </span>
          <input
            type="range"
            aria-label="Extra payment per month"
            aria-valuetext={formatCurrency(extra, false)}
            min={0}
            max={2000}
            step={25}
            value={extra}
            onChange={(e) => setExtra(Number(e.target.value))}
            className="flex-1 accent-[var(--accent)]"
          />
        </div>

        <div className="h-56 w-full" role="img" aria-label="Projected remaining debt over time">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={projection.curve} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="lfProjFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--chart-1)" stopOpacity={0.32} />
                  <stop offset="95%" stopColor="var(--chart-1)" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" strokeOpacity={0.5} />
              <XAxis dataKey="label" tick={chartTick} />
              <YAxis tickFormatter={(v) => formatCurrencyCompact(Number(v))} tick={chartTick} width={52} />
              <Tooltip
                formatter={(val) => [formatCurrency(Number(val)), "Remaining Debt"]}
                contentStyle={chartTooltipStyle}
              />
              <Area
                type="monotone"
                dataKey="remainingBalance"
                stroke="var(--chart-1)"
                strokeWidth={2}
                fill="url(#lfProjFill)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      <Modal
        open={Boolean(payDebt)}
        onClose={() => setPayDebt(null)}
        title={payDebt ? `Log Payment — ${payDebt.name}` : "Log Payment"}
        subtitle={payDebt ? `${formatCurrency(payDebt.currentBalance)} remaining` : undefined}
      >
        <form onSubmit={logPayment} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Payment Amount ($)">
              <NumericInput value={payAmount} onChange={setPayAmount} />
            </Field>
            <Field label="Payment Date">
              <input
                required
                type="date"
                max={todayIsoDate()}
                value={payDate}
                onChange={(e) => setPayDate(e.target.value)}
                className="lf-input"
              />
            </Field>
          </div>
          <Field label="Note">
            <input
              maxLength={240}
              value={payNote}
              onChange={(e) => setPayNote(e.target.value)}
              className="lf-input"
              placeholder="Optional note"
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setPayDebt(null)} className="lf-btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={busy || payAmount <= 0} className="lf-btn-primary">
              Record Payment
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
