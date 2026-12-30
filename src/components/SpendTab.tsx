"use client";

import React, { useEffect, useState } from "react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import { Plus, RefreshCw, Search, Trash2, Upload } from "lucide-react";
import { HelpPopover } from "@/components/HelpPopover";
import { Modal } from "@/components/Modal";
import { NumericInput } from "@/components/NumericInput";
import { chartTick, chartTooltipStyle, Field, LoadState, Segmented, useSave } from "@/components/ui";
import { CATEGORIES } from "@/components/financial-types";
import { api, useApi } from "@/lib/client";
import { formatCurrency, formatCurrencyCompact, formatDateShort, todayIsoDate } from "@/lib/format";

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
  matchingCount: number;
  summary: { totalSpend: number; totalIncome: number; budget: number };
  categoryBreakdown: Array<{ category: string; amount: number }>;
  categories: string[];
  sync: { status: string; lastSyncAt: string | null; configured: boolean };
}

interface RecurringCharge {
  merchant: string;
  occurrences: number;
  avgAmount: number;
  lastDate: string;
  category: string;
}

type Scope = "month" | "year" | "all";

const MAX_BARS = 8;

/** The largest categories, with the rest added up as "Other", so the chart stays readable. */
function topCategories(rows: SpendPayload["categoryBreakdown"]) {
  if (rows.length <= MAX_BARS) return rows;
  const rest = rows.slice(MAX_BARS - 1).reduce((sum, r) => sum + r.amount, 0);
  return [...rows.slice(0, MAX_BARS - 1), { category: "Other", amount: Number(rest.toFixed(2)) }];
}

export function SpendTab() {
  const [scope, setScope] = useState<Scope>("month");
  const [month, setMonth] = useState(() => todayIsoDate().slice(0, 7));
  const [year, setYear] = useState(() => todayIsoDate().slice(0, 4));
  const [category, setCategory] = useState("");
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setAppliedQuery(query.trim()), 250); // wait for a pause in typing
    return () => clearTimeout(timer);
  }, [query]);

  const filters = new URLSearchParams({ scope });
  if (scope === "month") filters.set("month", month);
  if (scope === "year") filters.set("year", year);
  if (category) filters.set("category", category);
  if (appliedQuery) filters.set("q", appliedQuery);
  const url = `/api/financial/transactions?${filters}`;
  const { data: spend, error, reload: reloadSpend } = useApi<SpendPayload>(url);
  const { data: detected, reload: reloadRecurring } = useApi<{ recurring: RecurringCharge[] }>(
    "/api/financial/recurring"
  );
  const reload = () => Promise.all([reloadSpend(), reloadRecurring()]);
  const { notice, busy, save } = useSave();

  // Rows fetched with "Load more", on top of the first page in `spend`
  const [more, setMore] = useState<TxItem[]>([]);
  useEffect(() => setMore([]), [spend]);

  const [importOpen, setImportOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);

  if (!spend) return <LoadState error={error} onRetry={reloadSpend} />;

  const recurring = detected?.recurring ?? [];
  const rows = [...spend.transactions, ...more];
  const categoryOptions = [...new Set([...CATEGORIES, ...spend.categories])];
  const chartRows = topCategories(spend.categoryBreakdown);
  const budget = spend.summary.budget * (scope === "year" ? 12 : 1);
  const budgetLeft = budget - spend.summary.totalSpend;

  const loadMore = () =>
    save(async () => {
      const next = await api<{ transactions: TxItem[] }>(`${url}&offset=${rows.length}`);
      setMore((prev) => [...prev, ...next.transactions]);
      return `Showing ${rows.length + next.transactions.length} of ${spend.matchingCount}.`;
    });

  const changeCategory = (tx: TxItem, next: string) =>
    save(async () => {
      await api(`/api/financial/transactions/${tx.id}`, "PATCH", { category: next });
      await reload();
      return `${tx.merchant} moved to ${next}.`;
    });

  const removeTx = (tx: TxItem) => {
    if (!window.confirm(`Delete ${tx.merchant}, ${formatCurrency(Math.abs(tx.amount))}?`)) return;
    void save(async () => {
      await api(`/api/financial/transactions/${tx.id}`, "DELETE");
      await reload();
      return "Transaction deleted.";
    });
  };

  const syncBank = async () => {
    setSyncing(true);
    await save(async () => {
      const result = await api<{ accountsSynced: number; transactionsImported: number }>(
        "/api/financial/simplefin/sync",
        "POST"
      );
      await reload();
      return `Synced ${result.accountsSynced} accounts (${result.transactionsImported} new transactions).`;
    });
    setSyncing(false);
  };

  return (
    <div className="space-y-4">
      {notice}
      {error && <LoadState error={error} onRetry={reloadSpend} />}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="lf-card p-4">
          <span className="text-xs font-medium text-text-muted">Total Spend</span>
          <p className="mt-1 text-2xl font-bold tabular-nums text-negative">
            {formatCurrency(spend.summary.totalSpend)}
          </p>
        </div>
        <div className="lf-card p-4">
          <span className="text-xs font-medium text-text-muted">
            {scope === "year" ? "Yearly Budget (12 × monthly)" : "Monthly Budget"}
          </span>
          {scope === "all" ? (
            <p className="mt-1 text-sm text-text-muted">Choose a month or year to compare with your budget.</p>
          ) : (
            <p className={`mt-1 text-2xl font-bold tabular-nums ${budgetLeft < 0 ? "text-negative" : "text-text"}`}>
              {formatCurrency(Math.abs(budgetLeft), false)}
              <span className="ml-1.5 text-xs font-normal text-text-muted">
                {budgetLeft < 0 ? "over" : "left of"} {formatCurrency(budget, false)}
              </span>
            </p>
          )}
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
                    : spend.sync.status === "error"
                      ? "bg-negative-soft text-negative"
                      : "bg-surface-3 text-text-muted"
              }`}
            >
              {spend.sync.status}
            </span>
          </div>
          <p className="text-[11px] text-text-muted">
            {!spend.sync.configured
              ? "Add a SimpleFIN token in Settings to sync."
              : spend.sync.lastSyncAt
                ? `Last synced ${new Date(spend.sync.lastSyncAt).toLocaleString()}`
                : "Connected, not synced yet."}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || !spend.sync.configured}
              onClick={syncBank}
              className="lf-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
              Sync SimpleFIN
            </button>
            <button
              type="button"
              onClick={() => setImportOpen(true)}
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
          <div
            className="h-60 w-full"
            role="img"
            aria-label={`Spending by category: ${chartRows
              .slice(0, 5)
              .map((c) => `${c.category} ${formatCurrency(c.amount)}`)
              .join(", ")}`}
          >
            {chartRows.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-text-muted">
                No outflow transactions for this period.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartRows} layout="vertical" margin={{ left: 10, right: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" strokeOpacity={0.4} />
                  <XAxis type="number" tickFormatter={(v) => formatCurrencyCompact(Number(v))} tick={chartTick} />
                  <YAxis dataKey="category" type="category" width={92} tick={chartTick} />
                  <Tooltip
                    formatter={(val) => [formatCurrency(Number(val)), "Spend"]}
                    contentStyle={chartTooltipStyle}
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
              content="Finds merchants that charge similar amounts on a steady rhythm, such as weekly, monthly or yearly."
            />
          </div>
          <div className="max-h-60 space-y-2 overflow-y-auto">
            {recurring.length === 0 ? (
              <p className="py-8 text-center text-xs text-text-muted">
                Import more months of transactions to detect recurring subscriptions.
              </p>
            ) : (
              recurring.map((r) => (
                <div
                  key={r.merchant}
                  className="flex items-center justify-between rounded-lg bg-surface-2 px-3 py-2 text-xs"
                >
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

      <div className="lf-card overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          <div className="relative min-w-[180px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search merchant or category..."
              aria-label="Search transactions"
              className="lf-input py-1.5 pl-8 text-xs"
            />
          </div>
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value as Scope)}
            aria-label="Time span"
            className="lf-input w-auto py-1.5 text-xs"
          >
            <option value="month">Month</option>
            <option value="year">Year</option>
            <option value="all">All Time</option>
          </select>
          {scope === "month" && (
            <input
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value || todayIsoDate().slice(0, 7))}
              aria-label="Month"
              placeholder="YYYY-MM"
              className="lf-input w-auto py-1.5 text-xs"
            />
          )}
          {scope === "year" && (
            <input
              type="text"
              inputMode="numeric"
              value={year}
              onChange={(e) => setYear(e.target.value.replace(/[^0-9]/g, "").slice(0, 4))}
              aria-label="Year"
              className="lf-input w-20 py-1.5 text-xs tabular-nums"
            />
          )}
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label="Category filter"
            className="lf-input w-auto max-w-[11rem] py-1.5 text-xs"
          >
            <option value="">All Categories</option>
            {categoryOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="lf-btn-primary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Transaction
          </button>
        </div>
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-xs sm:text-sm">
            <thead className="border-b border-border bg-surface-2 text-[11px] uppercase tracking-wide text-text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">Date</th>
                <th className="px-3 py-2 font-medium">Merchant</th>
                <th className="px-3 py-2 font-medium">Category</th>
                <th className="px-3 py-2 text-right font-medium">Amount</th>
                <th className="py-2 pl-1 pr-4">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-xs text-text-muted">
                    No transactions match. Try another month or clear the search.
                  </td>
                </tr>
              )}
              {rows.map((tx) => (
                <tr key={tx.id}>
                  <td className="whitespace-nowrap px-4 py-2 tabular-nums text-text-muted">
                    {formatDateShort(tx.txDate)}
                  </td>
                  <td className="px-3 py-2">
                    <p className="font-medium text-text">{tx.merchant}</p>
                    <p className="text-[11px] text-text-muted">
                      {[tx.description, tx.accountName].filter(Boolean).join(" · ")}
                    </p>
                  </td>
                  <td className="px-3 py-2">
                    <select
                      value={tx.category}
                      disabled={busy}
                      onChange={(e) => changeCategory(tx, e.target.value)}
                      aria-label={`Category for ${tx.merchant}`}
                      className="lf-input w-auto max-w-[11rem] py-1 text-xs"
                    >
                      {[...new Set([...categoryOptions, tx.category])].map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td
                    className={`whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums ${
                      tx.amount < 0 ? "text-positive" : "text-text"
                    }`}
                  >
                    {tx.amount < 0 ? `+${formatCurrency(Math.abs(tx.amount))}` : formatCurrency(tx.amount)}
                  </td>
                  <td className="py-2 pl-1 pr-4 text-right">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => removeTx(tx)}
                      aria-label={`Delete ${tx.merchant}`}
                      className="rounded-lg p-1.5 text-negative hover:bg-negative-soft"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length > 0 && (
          <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-2.5 text-xs text-text-muted">
            <span>
              Showing {rows.length.toLocaleString()} of {spend.matchingCount.toLocaleString()}
            </span>
            {rows.length < spend.matchingCount && (
              <button type="button" disabled={busy} onClick={loadMore} className="lf-btn-secondary py-1.5 text-xs">
                Load more
              </button>
            )}
          </div>
        )}
      </div>

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Transaction">
        <AddTransactionForm
          busy={busy}
          categories={categoryOptions}
          onClose={() => setAddOpen(false)}
          onSubmit={async (tx) => {
            const ok = await save(async () => {
              await api("/api/financial/transactions", "POST", tx);
              await reload();
              return "Transaction added.";
            });
            if (ok) setAddOpen(false);
          }}
        />
      </Modal>
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import CSV / TSV / OFX Transactions"
        subtitle="Choose a file from your bank, or paste rows from Google Sheets."
      >
        <ImportForm
          busy={busy}
          onClose={() => setImportOpen(false)}
          onSubmit={async (input) => {
            const ok = await save(async () => {
              const r = await api<ImportResult>("/api/financial/import", "POST", input);
              await reload();
              return describeImport(r);
            });
            if (ok) setImportOpen(false);
          }}
        />
      </Modal>
    </div>
  );
}

interface NewTransaction {
  txDate: string;
  merchant: string;
  category: string;
  amount: number;
}

function AddTransactionForm(props: {
  busy: boolean;
  categories: string[];
  onClose: () => void;
  onSubmit: (tx: NewTransaction) => void;
}) {
  const [direction, setDirection] = useState<"out" | "in">("out");
  const [form, setForm] = useState<NewTransaction>({
    txDate: todayIsoDate(),
    merchant: "",
    category: "Uncategorized",
    amount: 0,
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        props.onSubmit({ ...form, amount: direction === "out" ? form.amount : -form.amount });
      }}
      className="space-y-3"
    >
      <Segmented
        label="Money out or in"
        value={direction}
        onChange={(next) => {
          setDirection(next);
          setForm({ ...form, category: next === "in" ? "Income" : "Uncategorized" });
        }}
        options={[
          { id: "out", label: "Money out" },
          { id: "in", label: "Money in" },
        ]}
      />
      <Field label="Merchant">
        <input
          required
          maxLength={120}
          value={form.merchant}
          onChange={(e) => setForm({ ...form, merchant: e.target.value })}
          className="lf-input"
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount ($)">
          <NumericInput value={form.amount} onChange={(amount) => setForm({ ...form, amount })} />
        </Field>
        <Field label="Date">
          <input
            required
            type="date"
            value={form.txDate}
            onChange={(e) => setForm({ ...form, txDate: e.target.value })}
            className="lf-input"
          />
        </Field>
        <Field label="Category" className="col-span-2">
          <select
            value={form.category}
            onChange={(e) => setForm({ ...form, category: e.target.value })}
            className="lf-input"
          >
            {props.categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={props.onClose} className="lf-btn-secondary">
          Cancel
        </button>
        <button type="submit" disabled={props.busy || form.amount <= 0} className="lf-btn-primary">
          Add Transaction
        </button>
      </div>
    </form>
  );
}

interface ImportResult {
  importedCount: number;
  duplicateCount: number;
  skippedRows: number;
  flippedSigns: boolean;
}

function describeImport(r: ImportResult): string {
  const parts = [`Imported ${r.importedCount} transactions.`];
  if (r.duplicateCount > 0) parts.push(`${r.duplicateCount} were already here.`);
  if (r.skippedRows > 0) parts.push(`${r.skippedRows} rows had no usable date or amount.`);
  if (r.flippedSigns) parts.push("Negative amounts were read as spending.");
  return parts.join(" ");
}

interface ImportInput {
  format: "csv" | "ofx";
  content: string;
  spendingSign: "auto" | "positive" | "negative";
}

function ImportForm(props: { busy: boolean; onClose: () => void; onSubmit: (input: ImportInput) => void }) {
  const [input, setInput] = useState<ImportInput>({ format: "csv", content: "", spendingSign: "auto" });

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    const content = await file.text();
    setInput({ ...input, content, format: /<OFX>|<STMTTRN>/i.test(content) ? "ofx" : "csv" });
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        props.onSubmit(input);
      }}
      className="space-y-3"
    >
      <Field label="File">
        <input
          type="file"
          accept=".csv,.tsv,.txt,.ofx,.qfx,text/csv"
          onChange={(e) => void readFile(e.target.files?.[0])}
          className="block w-full text-xs text-text-muted file:mr-3 file:rounded-lg file:border file:border-solid file:border-border file:bg-surface-2 file:px-3 file:py-2 file:text-xs file:font-medium file:text-text"
        />
      </Field>
      <Segmented
        label="Format"
        value={input.format}
        onChange={(format) => setInput({ ...input, format })}
        options={[
          { id: "csv", label: "CSV / TSV" },
          { id: "ofx", label: "OFX" },
        ]}
      />
      <textarea
        required
        rows={7}
        value={input.content}
        onChange={(e) => setInput({ ...input, content: e.target.value })}
        aria-label="Transactions to import"
        placeholder={
          input.format === "csv"
            ? "Date,Merchant,Amount,Category\n2026-12-20,Kroger,84.50,Groceries"
            : "<STMTTRN><DTPOSTED>20261220<TRNAMT>-84.50<NAME>Kroger</STMTTRN>"
        }
        className="lf-input font-mono text-xs"
      />
      {input.format === "csv" && (
        <Field label="How does this file show purchases?">
          <select
            value={input.spendingSign}
            onChange={(e) => setInput({ ...input, spendingSign: e.target.value as ImportInput["spendingSign"] })}
            className="lf-input"
          >
            <option value="auto">Work it out for me</option>
            <option value="positive">As plus amounts (84.50)</option>
            <option value="negative">As minus amounts (-84.50)</option>
          </select>
        </Field>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={props.onClose} className="lf-btn-secondary">
          Cancel
        </button>
        <button type="submit" disabled={props.busy} className="lf-btn-primary">
          {props.busy ? "Importing..." : "Import"}
        </button>
      </div>
    </form>
  );
}
