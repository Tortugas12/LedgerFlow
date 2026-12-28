"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import {
  Plus,
  Pencil,
  Trash2,
  History,
  RefreshCw,
  Upload,
  CheckCircle2,
  Circle,
  Search,
  DollarSign,
} from "lucide-react";
import { ProgressGraphs } from "@/components/ProgressGraphs";
import { NumericInput } from "@/components/NumericInput";
import { HelpPopover } from "@/components/HelpPopover";
import { Modal } from "@/components/Modal";
import { projectPayoff, calculateSnowballPlan } from "@/lib/snowball";
import { formatCurrency, formatCurrencyCompact, formatDateShort, todayIsoDate } from "@/lib/format";
import type { SnapshotPoint } from "@/lib/charts";

interface DebtItem {
  id: string;
  name: string;
  category: string;
  originalBalance: number;
  currentBalance: number;
  minPayment: number;
  apr: number;
  dueDay: number;
  paidOffPct: number;
}

interface BillItem {
  id: string;
  name: string;
  category: string;
  amount: number;
  dueDay: number;
  frequency: string;
  isPaidCurrentPeriod: boolean;
  autoPay: boolean;
}

interface FinancialSummary {
  kpis: {
    totalDebt: number;
    totalOriginalDebt: number;
    totalPaidOff: number;
    checkingTotal: number;
    savingsTotal: number;
    monthlySurplus: number;
    monthSpend: number;
    monthIncome: number;
    monthlyBudget: number;
    cashBuffer: number;
    strategy: "snowball" | "avalanche";
    nextPayday: string | null;
  };
  debts: DebtItem[];
  bills: BillItem[];
  snapshots: SnapshotPoint[];
}

interface TxItem {
  id: string;
  txDate: string;
  merchant: string;
  description: string;
  category: string;
  amount: number;
  accountName: string;
  source: string;
}

interface SpendPayload {
  transactions: TxItem[];
  summary: { totalSpend: number; totalIncome: number; budget: number };
  categoryBreakdown: Array<{ category: string; amount: number }>;
  recurring: Array<{ merchant: string; occurrences: number; avgAmount: number; lastDate: string; category: string }>;
  sync: { status: string; lastSyncAt: string | null; configured: boolean };
}

const CATEGORIES = [
  "Groceries",
  "Utilities",
  "Housing",
  "Auto & Fuel",
  "Dining",
  "Subscriptions",
  "Shopping",
  "Healthcare",
  "Insurance",
  "Income",
  "Uncategorized",
];

export function FinancialView() {
  const [subTab, setSubTab] = useState<"summary" | "spend" | "snowball">("summary");
  const [summary, setSummary] = useState<FinancialSummary | null>(null);
  const [spend, setSpend] = useState<SpendPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string>("");

  // Spend filters
  const [txScope, setTxScope] = useState<"month" | "year" | "all">("month");
  const [txMonth, setTxMonth] = useState(() => todayIsoDate().slice(0, 7));
  const [txYear, setTxYear] = useState(() => todayIsoDate().slice(0, 4));
  const [txQuery, setTxQuery] = useState("");
  const [txCategory, setTxCategory] = useState("");
  const [syncing, setSyncing] = useState(false);

  // Modals
  const [debtModalOpen, setDebtModalOpen] = useState(false);
  const [editingDebt, setEditingDebt] = useState<DebtItem | null>(null);
  const [debtForm, setDebtForm] = useState({
    name: "",
    category: "credit_card",
    originalBalance: 0,
    currentBalance: 0,
    minPayment: 0,
    apr: 0,
    dueDay: 15,
  });

  const [historyDebt, setHistoryDebt] = useState<DebtItem | null>(null);
  const [historyPoints, setHistoryPoints] = useState<Array<{ paymentDate: string; amount: number; balanceAfter: number; note: string }>>([]);

  const [payModalDebt, setPayModalDebt] = useState<DebtItem | null>(null);
  const [payAmount, setPayAmount] = useState(0);
  const [payNote, setPayNote] = useState("");

  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importFormat, setImportFormat] = useState<"csv" | "ofx">("csv");
  const [importText, setImportText] = useState("");

  const [extraSlider, setExtraSlider] = useState(250);

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  };

  const loadSummary = useCallback(async () => {
    const res = await fetch("/api/financial/summary", { cache: "no-store" });
    if (res.ok) setSummary(await res.json());
  }, []);

  const loadSpend = useCallback(async () => {
    const qs = new URLSearchParams({
      scope: txScope,
      month: txMonth,
      year: txYear,
      q: txQuery,
      category: txCategory,
    });
    const res = await fetch(`/api/financial/transactions?${qs.toString()}`, { cache: "no-store" });
    if (res.ok) setSpend(await res.json());
  }, [txScope, txMonth, txYear, txQuery, txCategory]);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      await Promise.all([
        subTab === "spend" ? loadSpend() : loadSummary(),
      ]);
      if (active) setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [subTab, loadSummary, loadSpend]);

  const openAddDebt = () => {
    setEditingDebt(null);
    setDebtForm({
      name: "",
      category: "credit_card",
      originalBalance: 0,
      currentBalance: 0,
      minPayment: 0,
      apr: 0,
      dueDay: 15,
    });
    setDebtModalOpen(true);
  };

  const openEditDebt = (d: DebtItem) => {
    setEditingDebt(d);
    setDebtForm({
      name: d.name,
      category: d.category,
      originalBalance: d.originalBalance,
      currentBalance: d.currentBalance,
      minPayment: d.minPayment,
      apr: d.apr,
      dueDay: d.dueDay,
    });
    setDebtModalOpen(true);
  };

  const handleSaveDebt = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = editingDebt ? `/api/financial/debts/${editingDebt.id}` : "/api/financial/debts";
    const method = editingDebt ? "PATCH" : "POST";
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(debtForm),
    });
    if (res.ok) {
      setDebtModalOpen(false);
      await loadSummary();
      flash(editingDebt ? "Debt updated." : "Debt added.");
    }
  };

  const handleDeleteDebt = async (d: DebtItem) => {
    if (!window.confirm(`Delete "${d.name}"?`)) return;
    const res = await fetch(`/api/financial/debts/${d.id}`, { method: "DELETE" });
    if (res.ok) {
      await loadSummary();
      flash("Debt removed.");
    }
  };

  const openHistory = async (d: DebtItem) => {
    setHistoryDebt(d);
    setHistoryPoints([]);
    const res = await fetch(`/api/financial/debts/${d.id}`, { cache: "no-store" });
    if (res.ok) {
      const json = await res.json();
      setHistoryPoints(json.payments ?? []);
    }
  };

  const handleLogPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModalDebt || payAmount <= 0) return;
    const res = await fetch(`/api/financial/debts/${payModalDebt.id}/payments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount: payAmount, note: payNote }),
    });
    if (res.ok) {
      setPayModalDebt(null);
      setPayAmount(0);
      setPayNote("");
      await loadSummary();
      flash("Payment logged.");
    }
  };

  const toggleBill = async (b: BillItem) => {
    await fetch(`/api/financial/bills/${b.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isPaidCurrentPeriod: !b.isPaidCurrentPeriod }),
    });
    await loadSummary();
  };

  const handleCategoryChange = async (txId: string, category: string) => {
    await fetch(`/api/financial/transactions/${txId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category }),
    });
    await loadSpend();
  };

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/financial/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ format: importFormat, content: importText }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setImportModalOpen(false);
      setImportText("");
      await loadSpend();
      flash(`Imported ${data.importedCount} transactions.`);
    } else {
      flash(data.error || "Import failed.");
    }
  };

  const handleSimpleFinSync = async () => {
    setSyncing(true);
    try {
      const res = await fetch("/api/financial/simplefin/sync", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        flash(`Synced ${data.accountsSynced} accounts (${data.transactionsImported} new transactions).`);
        await loadSpend();
      } else {
        flash(data.error || "SimpleFIN sync failed.");
      }
    } finally {
      setSyncing(false);
    }
  };

  const snowballLive = useMemo(() => {
    if (!summary) return null;
    return calculateSnowballPlan(
      summary.debts,
      summary.kpis.checkingTotal,
      summary.kpis.cashBuffer,
      summary.kpis.strategy
    );
  }, [summary]);

  const liveProjection = useMemo(() => {
    if (!summary) return null;
    return projectPayoff(summary.debts, extraSlider, summary.kpis.strategy, todayIsoDate());
  }, [summary, extraSlider]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-text">Financial</h1>
          <p className="text-xs text-text-muted">Private debts, spending, bank sync, and snowball payoff planning.</p>
        </div>
        <div className="inline-flex rounded-lg border border-border bg-surface p-0.5">
          {(["summary", "spend", "snowball"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setSubTab(tab)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold capitalize transition ${
                subTab === tab ? "bg-accent text-accent-text" : "text-text-muted hover:text-text"
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {toast && (
        <div className="rounded-lg border border-accent/40 bg-positive-soft px-3.5 py-2 text-xs font-medium text-positive">
          {toast}
        </div>
      )}

      {loading && <div className="lf-card p-8 text-center text-sm text-text-muted">Loading financials...</div>}

      {/* ================= SUMMARY VIEW ================= */}
      {!loading && subTab === "summary" && summary && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="lf-card p-4">
              <span className="text-xs font-medium text-text-muted">Total Debt</span>
              <p className="mt-1.5 text-xl font-bold tabular-nums text-negative sm:text-2xl">
                {formatCurrency(summary.kpis.totalDebt, false)}
              </p>
            </div>
            <div className="lf-card p-4">
              <span className="text-xs font-medium text-text-muted">Total Paid Off</span>
              <p className="mt-1.5 text-xl font-bold tabular-nums text-positive sm:text-2xl">
                {formatCurrency(summary.kpis.totalPaidOff, false)}
              </p>
            </div>
            <div className="lf-card p-4">
              <span className="text-xs font-medium text-text-muted">Checking / Cash</span>
              <p className="mt-1.5 text-xl font-bold tabular-nums text-text sm:text-2xl">
                {formatCurrency(summary.kpis.checkingTotal, false)}
              </p>
              <p className="mt-0.5 text-[11px] tabular-nums text-text-muted">
                Savings: {formatCurrency(summary.kpis.savingsTotal, false)}
              </p>
            </div>
            <div className="lf-card p-4">
              <span className="text-xs font-medium text-text-muted">Monthly Surplus</span>
              <p
                className={`mt-1.5 text-xl font-bold tabular-nums sm:text-2xl ${
                  summary.kpis.monthlySurplus >= 0 ? "text-positive" : "text-negative"
                }`}
              >
                {summary.kpis.monthlySurplus >= 0 ? "+" : ""}
                {formatCurrency(summary.kpis.monthlySurplus, false)}
              </p>
            </div>
          </div>

          <ProgressGraphs
            snapshots={summary.snapshots}
            debtTitle="All Debts Progress"
            bankTitle="Bank Accounts & Savings"
          />

          {/* Debts List with Progress Bars on EVERY Debt + CRUD + History */}
          <div className="lf-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
              <h3 className="text-sm font-semibold text-text">All Debts</h3>
              <button type="button" onClick={openAddDebt} className="lf-btn-primary inline-flex items-center gap-1.5 py-1.5 text-xs">
                <Plus className="h-3.5 w-3.5" />
                Add Debt
              </button>
            </div>
            <div className="divide-y divide-border">
              {summary.debts.length === 0 ? (
                <div className="p-6 text-center text-sm text-text-muted">No debts added yet.</div>
              ) : (
                summary.debts.map((d) => (
                  <div key={d.id} className="p-4 transition hover:bg-surface-2/40">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-text">{d.name}</p>
                        <p className="text-[11px] text-text-muted tabular-nums">
                          Min {formatCurrency(d.minPayment)} · {d.apr}% APR · Due day {d.dueDay}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="mr-2 text-right">
                          <p className="text-sm font-bold tabular-nums text-text">
                            {formatCurrency(d.currentBalance)}
                          </p>
                          <p className="text-[11px] tabular-nums text-text-muted">
                            of {formatCurrency(d.originalBalance, false)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => openHistory(d)}
                          className="lf-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs"
                          title="Debt History Graph"
                        >
                          <History className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">History</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditDebt(d)}
                          className="rounded-lg p-1.5 text-text-muted hover:bg-surface-2 hover:text-text"
                          title="Edit debt"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteDebt(d)}
                          className="rounded-lg p-1.5 text-negative hover:bg-negative-soft"
                          title="Delete debt"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="mt-2.5 flex items-center gap-3">
                      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-surface-3">
                        <div
                          className="h-full rounded-full bg-positive transition-all"
                          style={{ width: `${d.paidOffPct}%` }}
                        />
                      </div>
                      <span className="w-12 text-right text-xs font-semibold tabular-nums text-positive">
                        {d.paidOffPct}%
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Recurring Bills Checklist */}
          <div className="lf-card overflow-hidden">
            <div className="border-b border-border px-4 py-3">
              <h3 className="text-sm font-semibold text-text">Recurring Bills Checklist</h3>
            </div>
            <div className="divide-y divide-border">
              {summary.bills.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => toggleBill(b)}
                  className="flex w-full items-center justify-between px-4 py-3 text-left transition hover:bg-surface-2/50"
                >
                  <div className="flex items-center gap-2.5">
                    {b.isPaidCurrentPeriod ? (
                      <CheckCircle2 className="h-4 w-4 text-positive" />
                    ) : (
                      <Circle className="h-4 w-4 text-text-muted" />
                    )}
                    <div>
                      <p className={`text-sm font-medium ${b.isPaidCurrentPeriod ? "text-text-muted line-through" : "text-text"}`}>
                        {b.name}
                      </p>
                      <p className="text-[11px] text-text-muted">
                        Due day {b.dueDay} · {b.category} {b.autoPay ? "· Auto-pay" : ""}
                      </p>
                    </div>
                  </div>
                  <span className="text-sm font-semibold tabular-nums text-text">{formatCurrency(b.amount)}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ================= SPEND VIEW ================= */}
      {!loading && subTab === "spend" && spend && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="lf-card p-4">
              <span className="text-xs font-medium text-text-muted">Total Spend</span>
              <p className="mt-1 text-2xl font-bold tabular-nums text-negative">
                {formatCurrency(spend.summary.totalSpend)}
              </p>
            </div>
            <div className="lf-card p-4">
              <span className="text-xs font-medium text-text-muted">Budget vs. Actual</span>
              <p className="mt-1 text-2xl font-bold tabular-nums text-text">
                {formatCurrency(spend.summary.budget - spend.summary.totalSpend, false)}
                <span className="ml-1.5 text-xs font-normal text-text-muted">remaining</span>
              </p>
            </div>
            <div className="lf-card flex flex-col justify-between gap-2 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-text-muted">Bank Sync</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                    spend.sync.status === "connected"
                      ? "bg-positive-soft text-positive"
                      : spend.sync.status === "configured"
                        ? "bg-info-soft text-info"
                        : "bg-surface-3 text-text-muted"
                  }`}
                >
                  {spend.sync.status}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={syncing}
                  onClick={handleSimpleFinSync}
                  className="lf-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
                  Sync SimpleFIN
                </button>
                <button
                  type="button"
                  onClick={() => setImportModalOpen(true)}
                  className="lf-btn-primary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Import CSV/OFX
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Category Breakdown Bar Chart */}
            <div className="lf-card p-4">
              <h3 className="mb-3 text-sm font-semibold text-text">Spending by Category</h3>
              <div className="h-52 w-full">
                {spend.categoryBreakdown.length === 0 ? (
                  <div className="flex h-full items-center justify-center text-xs text-text-muted">
                    No outflow transactions for this period.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={spend.categoryBreakdown} layout="vertical" margin={{ left: 10, right: 16 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" strokeOpacity={0.4} />
                      <XAxis type="number" tickFormatter={(v) => formatCurrencyCompact(Number(v))} tick={{ fill: "var(--text-muted)", fontSize: 11 }} />
                      <YAxis dataKey="category" type="category" width={92} tick={{ fill: "var(--text-muted)", fontSize: 11 }} />
                      <Tooltip
                        formatter={(val) => [formatCurrency(Number(val)), "Spend"]}
                        contentStyle={{
                          backgroundColor: "var(--surface)",
                          borderColor: "var(--border)",
                          borderRadius: "8px",
                          fontSize: "12px",
                          color: "var(--text)",
                        }}
                      />
                      <Bar dataKey="amount" fill="var(--chart-1)" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            {/* Recurring Charges Detector */}
            <div className="lf-card p-4">
              <div className="mb-3 flex items-center gap-1.5">
                <h3 className="text-sm font-semibold text-text">Detected Recurring Charges</h3>
                <HelpPopover
                  title="Recurring Detector"
                  content="Flags merchants billed 2+ times with similar amounts so you can spot subscriptions."
                />
              </div>
              <div className="space-y-2">
                {spend.recurring.length === 0 ? (
                  <p className="py-8 text-center text-xs text-text-muted">
                    Import more months of transactions to detect recurring subscriptions.
                  </p>
                ) : (
                  spend.recurring.map((r) => (
                    <div key={r.merchant} className="flex items-center justify-between rounded-lg bg-surface-2 px-3 py-2 text-xs">
                      <div>
                        <p className="font-semibold text-text">{r.merchant}</p>
                        <p className="text-text-muted">
                          {r.occurrences}× · {r.category} · last {formatDateShort(r.lastDate)}
                        </p>
                      </div>
                      <span className="font-bold tabular-nums text-text">{formatCurrency(r.avgAmount)}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Search & Filters + Transactions Table */}
          <div className="lf-card overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
              <div className="relative min-w-[180px] flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
                <input
                  value={txQuery}
                  onChange={(e) => setTxQuery(e.target.value)}
                  placeholder="Search merchant or category..."
                  className="lf-input pl-8 py-1.5 text-xs"
                />
              </div>
              <select
                value={txScope}
                onChange={(e) => setTxScope(e.target.value as "month" | "year" | "all")}
                className="lf-input w-auto py-1.5 text-xs"
              >
                <option value="month">Month</option>
                <option value="year">Year</option>
                <option value="all">All Time</option>
              </select>
              {txScope === "month" && (
                <input
                  type="month"
                  value={txMonth}
                  onChange={(e) => setTxMonth(e.target.value)}
                  className="lf-input w-auto py-1.5 text-xs"
                />
              )}
              {txScope === "year" && (
                <input
                  type="text"
                  inputMode="numeric"
                  value={txYear}
                  onChange={(e) => setTxYear(e.target.value.replace(/[^0-9]/g, "").slice(0, 4))}
                  className="lf-input w-20 py-1.5 text-xs tabular-nums"
                />
              )}
              <select
                value={txCategory}
                onChange={(e) => setTxCategory(e.target.value)}
                className="lf-input w-auto py-1.5 text-xs"
              >
                <option value="">All Categories</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] text-left text-xs sm:text-sm">
                <thead className="border-b border-border bg-surface-2 text-[11px] uppercase tracking-wide text-text-muted">
                  <tr>
                    <th className="px-4 py-2 font-medium">Date</th>
                    <th className="px-3 py-2 font-medium">Merchant</th>
                    <th className="px-3 py-2 font-medium">Category</th>
                    <th className="px-4 py-2 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {spend.transactions.map((tx) => (
                    <tr key={tx.id}>
                      <td className="px-4 py-2 tabular-nums text-text-muted whitespace-nowrap">
                        {formatDateShort(tx.txDate)}
                      </td>
                      <td className="px-3 py-2">
                        <p className="font-medium text-text">{tx.merchant}</p>
                        {tx.description && <p className="text-[11px] text-text-muted">{tx.description}</p>}
                      </td>
                      <td className="px-3 py-2">
                        <select
                          value={tx.category}
                          onChange={(e) => handleCategoryChange(tx.id, e.target.value)}
                          className="lf-input py-1 text-xs"
                        >
                          {CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td
                        className={`px-4 py-2 text-right font-semibold tabular-nums whitespace-nowrap ${
                          tx.amount < 0 ? "text-positive" : "text-text"
                        }`}
                      >
                        {tx.amount < 0 ? `+${formatCurrency(Math.abs(tx.amount))}` : formatCurrency(tx.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================= SNOWBALL VIEW ================= */}
      {!loading && subTab === "snowball" && summary && snowballLive && liveProjection && (
        <div className="space-y-5">
          {/* Next Paycheck Preview Banner */}
          <div className="lf-card p-5">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                Next Paycheck Preview ({summary.kpis.strategy})
              </span>
              <HelpPopover
                title="Extra Snowball Pool"
                content="Calculated as Checking Available minus Safety Buffer minus Minimum Debt Payments."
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
                <p className="text-lg font-bold tabular-nums text-text">
                  {formatCurrency(snowballLive.cashAvailable)}
                </p>
              </div>
              <div>
                <span className="text-xs text-text-muted">Buffer</span>
                <p className="text-lg font-bold tabular-nums text-warning">
                  {formatCurrency(snowballLive.buffer)}
                </p>
              </div>
              <div>
                <span className="text-xs text-text-muted">Extra Snowball Pool</span>
                <p className="text-lg font-bold tabular-nums text-positive">
                  {formatCurrency(snowballLive.extraPool)}
                </p>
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
                  {snowballLive.rows.map((row) => {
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
                              ? "Paid Off"
                              : row.status === "target"
                                ? "Target"
                                : "Minimum"}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {sourceDebt && (
                            <button
                              type="button"
                              onClick={() => {
                                setPayModalDebt(sourceDebt);
                                setPayAmount(row.suggestedPayment);
                              }}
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
                <p className="text-xs text-text-muted">
                  Drag the slider to test extra monthly payments above minimums.
                </p>
              </div>
              <div className="flex flex-wrap gap-5 text-right">
                <div>
                  <span className="block text-[11px] text-text-muted">Debt-Free Date</span>
                  <span className="text-base font-bold text-positive">
                    {formatDateShort(liveProjection.debtFreeDate)}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-text-muted">Total Interest</span>
                  <span className="text-base font-bold tabular-nums text-negative">
                    {formatCurrency(liveProjection.totalInterestPaid, false)}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-4">
              <span className="text-xs font-medium text-text-muted whitespace-nowrap">
                Extra / month: <strong className="text-text tabular-nums">{formatCurrency(extraSlider, false)}</strong>
              </span>
              <input
                type="range"
                min={0}
                max={2000}
                step={25}
                value={extraSlider}
                onChange={(e) => setExtraSlider(Number(e.target.value))}
                className="flex-1 accent-[var(--accent)]"
              />
            </div>

            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={liveProjection.curve} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="lfProjFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--chart-1)" stopOpacity={0.32} />
                      <stop offset="95%" stopColor="var(--chart-1)" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" strokeOpacity={0.5} />
                  <XAxis dataKey="label" tick={{ fill: "var(--text-muted)", fontSize: 11 }} />
                  <YAxis tickFormatter={(v) => formatCurrencyCompact(Number(v))} tick={{ fill: "var(--text-muted)", fontSize: 11 }} width={52} />
                  <Tooltip
                    formatter={(val) => [formatCurrency(Number(val)), "Remaining Debt"]}
                    contentStyle={{
                      backgroundColor: "var(--surface)",
                      borderColor: "var(--border)",
                      borderRadius: "8px",
                      fontSize: "12px",
                      color: "var(--text)",
                    }}
                  />
                  <Area type="monotone" dataKey="remainingBalance" stroke="var(--chart-1)" strokeWidth={2} fill="url(#lfProjFill)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Add/Edit Debt Modal */}
      <Modal
        open={debtModalOpen}
        onClose={() => setDebtModalOpen(false)}
        title={editingDebt ? `Edit ${editingDebt.name}` : "Add Debt"}
      >
        <form onSubmit={handleSaveDebt} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-text-muted">Name</label>
            <input
              required
              value={debtForm.name}
              onChange={(e) => setDebtForm({ ...debtForm, name: e.target.value })}
              className="lf-input"
              placeholder="e.g., Visa Card"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-text-muted">Category</label>
              <select
                value={debtForm.category}
                onChange={(e) => setDebtForm({ ...debtForm, category: e.target.value })}
                className="lf-input"
              >
                <option value="credit_card">Credit Card</option>
                <option value="auto">Auto Loan</option>
                <option value="student">Student Loan</option>
                <option value="medical">Medical</option>
                <option value="mortgage">Mortgage</option>
                <option value="personal">Personal Loan</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-text-muted">Due Day (1–31)</label>
              <NumericInput
                integerOnly
                value={debtForm.dueDay}
                onChange={(v) => setDebtForm({ ...debtForm, dueDay: Math.min(31, Math.max(1, v || 1)) })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-text-muted">Original Balance ($)</label>
              <NumericInput
                value={debtForm.originalBalance}
                onChange={(v) => setDebtForm({ ...debtForm, originalBalance: v })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-text-muted">Current Balance ($)</label>
              <NumericInput
                value={debtForm.currentBalance}
                onChange={(v) => setDebtForm({ ...debtForm, currentBalance: v })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-text-muted">Min Payment ($)</label>
              <NumericInput
                value={debtForm.minPayment}
                onChange={(v) => setDebtForm({ ...debtForm, minPayment: v })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-text-muted">APR (%)</label>
              <NumericInput
                value={debtForm.apr}
                onChange={(v) => setDebtForm({ ...debtForm, apr: v })}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setDebtModalOpen(false)} className="lf-btn-secondary">
              Cancel
            </button>
            <button type="submit" className="lf-btn-primary">
              {editingDebt ? "Save Changes" : "Add Debt"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Per-Debt History Graph Modal */}
      <Modal
        open={Boolean(historyDebt)}
        onClose={() => setHistoryDebt(null)}
        title={historyDebt ? `${historyDebt.name} — Payment History` : "History"}
        maxWidthClass="max-w-xl"
      >
        {historyDebt && (
          <div className="space-y-4">
            <div className="h-52 w-full">
              {historyPoints.length === 0 ? (
                <div className="flex h-full items-center justify-center text-xs text-text-muted">
                  No payments logged yet for this debt.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={historyPoints}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" strokeOpacity={0.5} />
                    <XAxis dataKey="paymentDate" tick={{ fill: "var(--text-muted)", fontSize: 11 }} />
                    <YAxis tickFormatter={(v) => formatCurrencyCompact(Number(v))} tick={{ fill: "var(--text-muted)", fontSize: 11 }} width={52} />
                    <Tooltip
                      formatter={(val) => [formatCurrency(Number(val)), "Balance After"]}
                      contentStyle={{
                        backgroundColor: "var(--surface)",
                        borderColor: "var(--border)",
                        borderRadius: "8px",
                        fontSize: "12px",
                        color: "var(--text)",
                      }}
                    />
                    <Area type="monotone" dataKey="balanceAfter" stroke="var(--chart-1)" fill="var(--positive-soft)" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
            <div className="max-h-48 space-y-1.5 overflow-y-auto text-xs">
              {historyPoints.map((p, idx) => (
                <div key={`${p.paymentDate}-${idx}`} className="flex items-center justify-between rounded bg-surface-2 px-3 py-2">
                  <div>
                    <span className="font-medium text-text">{formatDateShort(p.paymentDate)}</span>
                    {p.note && <span className="ml-2 text-text-muted">{p.note}</span>}
                  </div>
                  <div className="tabular-nums">
                    <span className="font-semibold text-positive">-{formatCurrency(p.amount)}</span>
                    <span className="ml-3 text-text-muted">Bal {formatCurrency(p.balanceAfter)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>

      {/* Log Payment Modal */}
      <Modal
        open={Boolean(payModalDebt)}
        onClose={() => setPayModalDebt(null)}
        title={payModalDebt ? `Log Payment — ${payModalDebt.name}` : "Log Payment"}
      >
        <form onSubmit={handleLogPayment} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-text-muted">Payment Amount ($)</label>
            <NumericInput value={payAmount} onChange={setPayAmount} ariaLabel="Payment amount" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-text-muted">Note</label>
            <input
              value={payNote}
              onChange={(e) => setPayNote(e.target.value)}
              className="lf-input"
              placeholder="Optional note"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setPayModalDebt(null)} className="lf-btn-secondary">
              Cancel
            </button>
            <button type="submit" className="lf-btn-primary">
              Record Payment
            </button>
          </div>
        </form>
      </Modal>

      {/* CSV/OFX Import Modal */}
      <Modal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        title="Import CSV / TSV / OFX Transactions"
        subtitle="Paste bank export or Google Sheets CSV/TSV rows below."
      >
        <form onSubmit={handleImport} className="space-y-3">
          <div className="inline-flex rounded-lg border border-border bg-surface-2 p-0.5">
            <button
              type="button"
              onClick={() => setImportFormat("csv")}
              className={`rounded-md px-3 py-1 text-xs font-semibold ${
                importFormat === "csv" ? "bg-accent text-accent-text" : "text-text-muted"
              }`}
            >
              CSV / TSV
            </button>
            <button
              type="button"
              onClick={() => setImportFormat("ofx")}
              className={`rounded-md px-3 py-1 text-xs font-semibold ${
                importFormat === "ofx" ? "bg-accent text-accent-text" : "text-text-muted"
              }`}
            >
              OFX
            </button>
          </div>
          <textarea
            required
            rows={7}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder={
              importFormat === "csv"
                ? "Date,Merchant,Amount,Category\n2026-12-20,Kroger,84.50,Groceries"
                : "<STMTTRN><DTPOSTED>20261220<TRNAMT>-84.50<NAME>Kroger</STMTTRN>"
            }
            className="lf-input font-mono text-xs"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setImportModalOpen(false)} className="lf-btn-secondary">
              Cancel
            </button>
            <button type="submit" className="lf-btn-primary">
              Import
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
