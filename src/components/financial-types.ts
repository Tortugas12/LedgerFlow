import type { SnapshotPoint } from "@/lib/charts";

export interface DebtItem {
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

export interface BillItem {
  id: string;
  name: string;
  category: string;
  amount: number;
  dueDay: number;
  frequency: string;
  isPaidCurrentPeriod: boolean;
  autoPay: boolean;
}

export interface AccountItem {
  id: string;
  name: string;
  accountType: string;
  institution: string;
  balance: number;
  externalId: string | null; // set when the balance comes from bank sync
}

export interface FinancialSummary {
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
  accounts: AccountItem[];
  debts: DebtItem[];
  bills: BillItem[];
  snapshots: SnapshotPoint[];
}

export const CATEGORIES = [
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
