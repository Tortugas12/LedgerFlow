"use client";

import React, { useState } from "react";
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import { Plus, Pencil, Trash2, History, CheckCircle2, Circle } from "lucide-react";
import { ProgressGraphs } from "@/components/ProgressGraphs";
import { NumericInput } from "@/components/NumericInput";
import { Modal } from "@/components/Modal";
import { chartTick, chartTooltipStyle, Field, LoadState, useSave } from "@/components/ui";
import type { AccountItem, BillItem, DebtItem, FinancialSummary } from "@/components/financial-types";
import { api, useApi } from "@/lib/client";
import { formatCurrency, formatCurrencyCompact, formatDateShort } from "@/lib/format";

type Draft<T> = Omit<T, "id"> & { id?: string }; // no id yet = adding a new one
type DebtDraft = Draft<Omit<DebtItem, "paidOffPct">>;
type BillDraft = Draft<Omit<BillItem, "isPaidCurrentPeriod">>;
type AccountDraft = Draft<Omit<AccountItem, "externalId">>;

const NEW_DEBT: DebtDraft = {
  name: "",
  category: "credit_card",
  originalBalance: 0,
  currentBalance: 0,
  minPayment: 0,
  apr: 0,
  dueDay: 15,
};
const NEW_BILL: BillDraft = {
  name: "",
  category: "Utilities",
  amount: 0,
  dueDay: 1,
  frequency: "monthly",
  autoPay: false,
};
const NEW_ACCOUNT: AccountDraft = { name: "", accountType: "checking", institution: "", balance: 0 };

const ACCOUNT_LABELS: Record<string, string> = {
  checking: "Checking",
  savings: "Savings",
  hysa: "High-yield savings",
  cash: "Cash",
  credit: "Credit card",
};
const FREQUENCY_LABELS: Record<string, string> = { monthly: "Monthly", biweekly: "Every 2 weeks", annual: "Yearly" };

const clampDay = (day: number) => Math.min(31, Math.max(1, day || 1));

export function FinancialSummaryTab() {
  const { data: summary, error, reload } = useApi<FinancialSummary>("/api/financial/summary");
  const { notice, busy, save } = useSave();
  const [debtForm, setDebtForm] = useState<DebtDraft | null>(null);
  const [billForm, setBillForm] = useState<BillDraft | null>(null);
  const [accountForm, setAccountForm] = useState<AccountDraft | null>(null);
  const [historyDebt, setHistoryDebt] = useState<DebtItem | null>(null);

  if (!summary) return <LoadState error={error} onRetry={reload} />;

  /** Adds or updates one record, depending on whether it has an id. */
  const store = async (path: string, draft: { id?: string }, done: string, close: () => void) => {
    const ok = await save(async () => {
      await api(draft.id ? `${path}/${draft.id}` : path, draft.id ? "PATCH" : "POST", draft);
      await reload();
      return done;
    });
    if (ok) close();
  };

  const remove = (url: string, name: string, done: string) => {
    if (!window.confirm(`Delete "${name}"?`)) return;
    void save(async () => {
      await api(url, "DELETE");
      await reload();
      return done;
    });
  };

  return (
    <div className="space-y-5">
      {notice}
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
          <span className="text-xs font-medium text-text-muted">This Month, In − Out</span>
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

      <div className="lf-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <h3 className="text-sm font-semibold text-text">Bank Accounts</h3>
          <button
            type="button"
            onClick={() => setAccountForm({ ...NEW_ACCOUNT })}
            className="lf-btn-primary inline-flex items-center gap-1.5 py-1.5 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Account
          </button>
        </div>
        <ul className="divide-y divide-border">
          {summary.accounts.length === 0 && (
            <li className="p-6 text-center text-sm text-text-muted">
              No accounts yet. Add one here, or connect your bank in Settings.
            </li>
          )}
          {summary.accounts.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-text">{a.name}</p>
                <p className="truncate text-[11px] text-text-muted">
                  {ACCOUNT_LABELS[a.accountType] ?? a.accountType}
                  {a.institution && ` · ${a.institution}`}
                  {a.externalId && " · updated by bank sync"}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <span className="mr-2 text-sm font-semibold tabular-nums text-text">{formatCurrency(a.balance)}</span>
                <RowActions
                  what={`account ${a.name}`}
                  busy={busy}
                  onEdit={() => setAccountForm(a)}
                  onDelete={() => remove(`/api/financial/accounts/${a.id}`, a.name, "Account removed.")}
                />
              </div>
            </li>
          ))}
        </ul>
      </div>

      {/* Debts List with Progress Bars on EVERY Debt + CRUD + History */}
      <div className="lf-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <h3 className="text-sm font-semibold text-text">All Debts</h3>
          <button
            type="button"
            onClick={() => setDebtForm({ ...NEW_DEBT })}
            className="lf-btn-primary inline-flex items-center gap-1.5 py-1.5 text-xs"
          >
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
                      <p className="text-sm font-bold tabular-nums text-text">{formatCurrency(d.currentBalance)}</p>
                      <p className="text-[11px] tabular-nums text-text-muted">
                        of {formatCurrency(d.originalBalance, false)}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={`History for ${d.name}`}
                      onClick={() => setHistoryDebt(d)}
                      className="lf-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs"
                      title="Debt History Graph"
                    >
                      <History className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">History</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Edit debt ${d.name}`}
                      onClick={() => setDebtForm(d)}
                      className="rounded-lg p-1.5 text-text-muted hover:bg-surface-2 hover:text-text"
                      title="Edit debt"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete debt ${d.name}`}
                      disabled={busy}
                      onClick={() => remove(`/api/financial/debts/${d.id}`, d.name, "Debt removed.")}
                      className="rounded-lg p-1.5 text-negative hover:bg-negative-soft"
                      title="Delete debt"
                    >
                      <Trash2 className="h-4 w-4" />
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

      <div className="lf-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <h3 className="text-sm font-semibold text-text">Recurring Bills Checklist</h3>
          <button
            type="button"
            onClick={() => setBillForm({ ...NEW_BILL })}
            className="lf-btn-primary inline-flex items-center gap-1.5 py-1.5 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Bill
          </button>
        </div>
        <ul className="divide-y divide-border">
          {summary.bills.length === 0 && (
            <li className="p-6 text-center text-sm text-text-muted">No recurring bills yet.</li>
          )}
          {summary.bills.map((b) => (
            <li key={b.id} className="flex items-center gap-1 pr-4 transition hover:bg-surface-2/50">
              <button
                type="button"
                aria-pressed={b.isPaidCurrentPeriod}
                aria-label={`Mark ${b.name} paid`}
                disabled={busy}
                onClick={() =>
                  save(async () => {
                    await api(`/api/financial/bills/${b.id}`, "PATCH", { isPaidCurrentPeriod: !b.isPaidCurrentPeriod });
                    await reload();
                    return b.isPaidCurrentPeriod ? `${b.name} is due again.` : `${b.name} marked paid.`;
                  })
                }
                className="flex min-w-0 flex-1 items-center justify-between gap-3 py-3 pl-4 text-left"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  {b.isPaidCurrentPeriod ? (
                    <CheckCircle2 className="h-5 w-5 shrink-0 text-positive" />
                  ) : (
                    <Circle className="h-5 w-5 shrink-0 text-text-muted" />
                  )}
                  <span className="min-w-0">
                    <span
                      className={`block truncate text-sm font-medium ${
                        b.isPaidCurrentPeriod ? "text-text-muted line-through" : "text-text"
                      }`}
                    >
                      {b.name}
                    </span>
                    <span className="block text-[11px] text-text-muted">
                      {FREQUENCY_LABELS[b.frequency] ?? b.frequency} · due day {b.dueDay} · {b.category}
                      {b.autoPay && " · Auto-pay"}
                    </span>
                  </span>
                </span>
                <span className="mr-2 shrink-0 text-sm font-semibold tabular-nums text-text">
                  {formatCurrency(b.amount)}
                </span>
              </button>
              <RowActions
                what={`bill ${b.name}`}
                busy={busy}
                onEdit={() => setBillForm(b)}
                onDelete={() => remove(`/api/financial/bills/${b.id}`, b.name, "Bill removed.")}
              />
            </li>
          ))}
        </ul>
      </div>

      <DebtFormModal
        key={`debt-${debtForm?.id ?? Boolean(debtForm)}`}
        initial={debtForm}
        busy={busy}
        onClose={() => setDebtForm(null)}
        onSave={(d) =>
          store("/api/financial/debts", d, d.id ? "Debt updated." : "Debt added.", () => setDebtForm(null))
        }
      />
      <BillFormModal
        key={`bill-${billForm?.id ?? Boolean(billForm)}`}
        initial={billForm}
        busy={busy}
        onClose={() => setBillForm(null)}
        onSave={(b) =>
          store("/api/financial/bills", b, b.id ? "Bill updated." : "Bill added.", () => setBillForm(null))
        }
      />
      <AccountFormModal
        key={`account-${accountForm?.id ?? Boolean(accountForm)}`}
        initial={accountForm}
        busy={busy}
        onClose={() => setAccountForm(null)}
        onSave={(a) =>
          store("/api/financial/accounts", a, a.id ? "Account updated." : "Account added.", () => setAccountForm(null))
        }
      />
      <Modal
        open={Boolean(historyDebt)}
        onClose={() => setHistoryDebt(null)}
        title={historyDebt ? `${historyDebt.name} — Payment History` : "History"}
        maxWidthClass="max-w-xl"
      >
        {historyDebt && <DebtHistory debt={historyDebt} onChanged={reload} />}
      </Modal>
    </div>
  );
}

function RowActions(props: { what: string; busy: boolean; onEdit: () => void; onDelete: () => void }) {
  return (
    <>
      <button
        type="button"
        onClick={props.onEdit}
        aria-label={`Edit ${props.what}`}
        className="rounded-lg p-1.5 text-text-muted hover:bg-surface-2 hover:text-text"
      >
        <Pencil className="h-4 w-4" />
      </button>
      <button
        type="button"
        disabled={props.busy}
        onClick={props.onDelete}
        aria-label={`Delete ${props.what}`}
        className="rounded-lg p-1.5 text-negative hover:bg-negative-soft"
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </>
  );
}

interface FormModalProps<T> {
  initial: T | null;
  busy: boolean;
  onClose: () => void;
  onSave: (draft: T) => void;
}

function DebtFormModal({ initial, busy, onClose, onSave }: FormModalProps<DebtDraft>) {
  const [form, setForm] = useState(initial ?? NEW_DEBT);
  return (
    <Modal open={Boolean(initial)} onClose={onClose} title={form.id ? `Edit ${initial?.name}` : "Add Debt"}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave(form);
        }}
        className="space-y-3"
      >
        <Field label="Name">
          <input
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="lf-input"
            placeholder="e.g., Visa Card"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category">
            <select
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="lf-input"
            >
              <option value="credit_card">Credit Card</option>
              <option value="auto">Auto Loan</option>
              <option value="student">Student Loan</option>
              <option value="medical">Medical</option>
              <option value="mortgage">Mortgage</option>
              <option value="personal">Personal Loan</option>
            </select>
          </Field>
          <Field label="Due Day (1–31)">
            <NumericInput
              integerOnly
              value={form.dueDay}
              onChange={(v) => setForm({ ...form, dueDay: Math.min(31, Math.max(1, v || 1)) })}
            />
          </Field>
          <Field label="Original Balance ($)">
            <NumericInput value={form.originalBalance} onChange={(v) => setForm({ ...form, originalBalance: v })} />
          </Field>
          <Field label="Current Balance ($)">
            <NumericInput value={form.currentBalance} onChange={(v) => setForm({ ...form, currentBalance: v })} />
          </Field>
          <Field label="Min Payment ($)">
            <NumericInput value={form.minPayment} onChange={(v) => setForm({ ...form, minPayment: v })} />
          </Field>
          <Field label="APR (%)">
            <NumericInput value={form.apr} onChange={(v) => setForm({ ...form, apr: v })} />
          </Field>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="lf-btn-secondary">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="lf-btn-primary">
            {form.id ? "Save Changes" : "Add Debt"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function BillFormModal({ initial, busy, onClose, onSave }: FormModalProps<BillDraft>) {
  const [form, setForm] = useState(initial ?? NEW_BILL);
  return (
    <Modal open={Boolean(initial)} onClose={onClose} title={form.id ? `Edit ${initial?.name}` : "Add Bill"}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave(form);
        }}
        className="space-y-3"
      >
        <Field label="Name">
          <input
            required
            maxLength={80}
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="lf-input"
            placeholder="e.g., Electric"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount ($)">
            <NumericInput value={form.amount} onChange={(amount) => setForm({ ...form, amount })} />
          </Field>
          <Field label="Due Day (1–31)">
            <NumericInput integerOnly value={form.dueDay} onChange={(v) => setForm({ ...form, dueDay: clampDay(v) })} />
          </Field>
          <Field label="Repeats">
            <select
              value={form.frequency}
              onChange={(e) => setForm({ ...form, frequency: e.target.value })}
              className="lf-input"
            >
              {Object.entries(FREQUENCY_LABELS).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Category">
            <input
              required
              maxLength={40}
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="lf-input"
            />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-xs text-text">
          <input
            type="checkbox"
            checked={form.autoPay}
            onChange={(e) => setForm({ ...form, autoPay: e.target.checked })}
          />
          Paid automatically by the bank
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="lf-btn-secondary">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="lf-btn-primary">
            {form.id ? "Save Changes" : "Add Bill"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function AccountFormModal({ initial, busy, onClose, onSave }: FormModalProps<AccountDraft>) {
  const [form, setForm] = useState(initial ?? NEW_ACCOUNT);
  return (
    <Modal open={Boolean(initial)} onClose={onClose} title={form.id ? `Edit ${initial?.name}` : "Add Account"}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave(form);
        }}
        className="space-y-3"
      >
        <Field label="Name">
          <input
            required
            maxLength={60}
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="lf-input"
            placeholder="e.g., Joint Checking"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Type">
            <select
              value={form.accountType}
              onChange={(e) => setForm({ ...form, accountType: e.target.value })}
              className="lf-input"
            >
              {Object.entries(ACCOUNT_LABELS).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Balance ($)">
            <NumericInput allowNegative value={form.balance} onChange={(balance) => setForm({ ...form, balance })} />
          </Field>
          <Field label="Bank (optional)" className="col-span-2">
            <input
              maxLength={60}
              value={form.institution}
              onChange={(e) => setForm({ ...form, institution: e.target.value })}
              className="lf-input"
            />
          </Field>
        </div>
        {form.accountType === "credit" && (
          <p className="text-xs text-text-muted">
            Credit cards are not counted as cash. Add the card under All Debts too, to plan paying it off.
          </p>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="lf-btn-secondary">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="lf-btn-primary">
            {form.id ? "Save Changes" : "Add Account"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface Payment {
  id: string;
  paymentDate: string;
  amount: number;
  balanceAfter: number;
  note: string;
}

function DebtHistory({ debt, onChanged }: { debt: DebtItem; onChanged: () => Promise<void> }) {
  const { data, error, reload } = useApi<{ payments: Payment[] }>(`/api/financial/debts/${debt.id}`);
  const { notice, busy, save } = useSave();
  if (!data) return <LoadState error={error} onRetry={reload} />;

  const removePayment = (p: Payment) => {
    if (!window.confirm(`Remove the ${formatCurrency(p.amount)} payment and add it back to the balance?`)) return;
    void save(async () => {
      await api(`/api/financial/debts/${debt.id}/payments?paymentId=${p.id}`, "DELETE");
      await Promise.all([reload(), onChanged()]);
      return "Payment removed. The balance is restored.";
    });
  };

  if (data.payments.length === 0) {
    return (
      <p className="py-10 text-center text-xs text-text-muted">
        {notice}
        No payments logged yet for this debt. Log one under Snowball.
      </p>
    );
  }
  return (
    <div className="space-y-4">
      {notice}
      <div className="h-52 w-full" role="img" aria-label={`Balance of ${debt.name} after each payment`}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data.payments}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" strokeOpacity={0.5} />
            <XAxis dataKey="paymentDate" tick={chartTick} />
            <YAxis tickFormatter={(v) => formatCurrencyCompact(Number(v))} tick={chartTick} width={52} />
            <Tooltip
              formatter={(val) => [formatCurrency(Number(val)), "Balance After"]}
              contentStyle={chartTooltipStyle}
            />
            <Area
              type="monotone"
              dataKey="balanceAfter"
              dot={data.payments.length === 1}
              stroke="var(--chart-1)"
              fill="var(--positive-soft)"
              strokeWidth={2}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <ul className="max-h-60 space-y-1.5 overflow-y-auto text-xs">
        {[...data.payments].reverse().map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-2 rounded bg-surface-2 px-3 py-1.5">
            <div className="min-w-0">
              <span className="font-medium text-text">{formatDateShort(p.paymentDate)}</span>
              {p.note && <span className="block truncate text-text-muted">{p.note}</span>}
            </div>
            <div className="flex shrink-0 items-center gap-2 tabular-nums">
              <span className="font-semibold text-positive">-{formatCurrency(p.amount)}</span>
              <span className="text-text-muted">Bal {formatCurrency(p.balanceAfter)}</span>
              <button
                type="button"
                disabled={busy}
                onClick={() => removePayment(p)}
                aria-label={`Remove the ${formatDateShort(p.paymentDate)} payment`}
                className="rounded-lg p-1.5 text-negative hover:bg-negative-soft"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
