import { eq, asc } from "drizzle-orm";
import { getDb } from "@/db";
import {
  users,
  userSettings,
  bankAccounts,
  balanceSnapshots,
  debts,
  recurringBills,
  transactions,
} from "@/db/schema";
import {
  generatePayPeriods,
  findNextPayday,
  type PayFrequency,
} from "@/lib/pay-schedule";
import { todayIsoDate } from "@/lib/format";

export interface HouseholdSummaryPayload {
  memberCount: number;
  totalDebt: number;
  totalOriginalDebt: number;
  totalPaidOff: number;
  checkingTotal: number;
  savingsTotal: number;
  netCashAvailable: number;
  bufferTotal: number;
  monthlySpend: number;
  nextPayday: string | null;
  debts: Array<{
    id: string;
    name: string;
    category: string;
    originalBalance: number;
    currentBalance: number;
    minPayment: number;
    apr: number;
    dueDay: number;
    paidOffPct: number;
  }>;
  bills: Array<{
    id: string;
    name: string;
    category: string;
    amount: number;
    dueDay: number;
    frequency: string;
    isPaidCurrentPeriod: boolean;
    autoPay: boolean;
  }>;
  snapshots: Array<{
    snapshotDate: string;
    checkingTotal: number;
    savingsTotal: number;
    debtTotal: number;
  }>;
}

/**
 * Read-only Household Financials aggregator.
 * STRICT PRIVACY: Explicitly NEVER queries or returns timesheetPeriods, timesheetDays,
 * hourlyRate, otMultiplier, estimatedTaxRate, actualNetOverride, note, or SimpleFIN credentials.
 */
export function buildHouseholdFinancials(dbOverride?: ReturnType<typeof getDb>): HouseholdSummaryPayload {
  const db = dbOverride ?? getDb();
  const today = todayIsoDate();
  const currentMonth = today.slice(0, 7);
  const currentYear = Number(today.slice(0, 4));

  const memberRows = db
    .select({
      id: users.id,
      isActive: users.isActive,
      isHouseholdMember: users.isHouseholdMember,
    })
    .from(users)
    .where(eq(users.isActive, true))
    .all()
    .filter((u) => u.isHouseholdMember);

  const memberIds = new Set(memberRows.map((u) => u.id));
  if (memberIds.size === 0) {
    return {
      memberCount: 0,
      totalDebt: 0,
      totalOriginalDebt: 0,
      totalPaidOff: 0,
      checkingTotal: 0,
      savingsTotal: 0,
      netCashAvailable: 0,
      bufferTotal: 0,
      monthlySpend: 0,
      nextPayday: null,
      debts: [],
      bills: [],
      snapshots: [],
    };
  }

  // Filter out users who opted out in their personal settings
  const optOutRows = db
    .select({
      userId: userSettings.userId,
      shareInHousehold: userSettings.shareInHousehold,
      cashBuffer: userSettings.cashBuffer,
      seedPayday: userSettings.seedPayday,
      payFrequency: userSettings.payFrequency,
      periodEndDayOfWeek: userSettings.periodEndDayOfWeek,
      paydayLagDays: userSettings.paydayLagDays,
    })
    .from(userSettings)
    .all();

  const sharingIds = new Set<string>();
  let bufferTotal = 0;
  let earliestNextPayday: string | null = null;

  for (const id of memberIds) {
    const setting = optOutRows.find((s) => s.userId === id);
    if (setting && !setting.shareInHousehold) continue;
    sharingIds.add(id);
    if (setting) {
      bufferTotal += setting.cashBuffer;
      const periods = generatePayPeriods(
        {
          seedPayday: setting.seedPayday,
          payFrequency: (setting.payFrequency as PayFrequency) || "biweekly",
          periodEndDayOfWeek: setting.periodEndDayOfWeek,
          paydayLagDays: setting.paydayLagDays,
        },
        currentYear,
        currentYear + 1
      );
      const next = findNextPayday(periods, today);
      if (next && (!earliestNextPayday || next.payDate < earliestNextPayday)) {
        earliestNextPayday = next.payDate;
      }
    }
  }

  const allAccounts = db
    .select({
      userId: bankAccounts.userId,
      accountType: bankAccounts.accountType,
      balance: bankAccounts.balance,
    })
    .from(bankAccounts)
    .all()
    .filter((a) => sharingIds.has(a.userId));

  let checkingTotal = 0;
  let savingsTotal = 0;
  for (const a of allAccounts) {
    if (a.accountType === "savings" || a.accountType === "hysa") {
      savingsTotal += a.balance;
    } else {
      checkingTotal += a.balance;
    }
  }

  const allDebts = db
    .select({
      id: debts.id,
      userId: debts.userId,
      name: debts.name,
      category: debts.category,
      originalBalance: debts.originalBalance,
      currentBalance: debts.currentBalance,
      minPayment: debts.minPayment,
      apr: debts.apr,
      dueDay: debts.dueDay,
      isActive: debts.isActive,
    })
    .from(debts)
    .orderBy(asc(debts.currentBalance))
    .all()
    .filter((d) => d.isActive && sharingIds.has(d.userId));

  let totalDebt = 0;
  let totalOriginalDebt = 0;
  const householdDebts = allDebts.map((d) => {
    totalDebt += d.currentBalance;
    totalOriginalDebt += d.originalBalance;
    const paidOffPct =
      d.originalBalance > 0
        ? Math.min(100, Math.max(0, ((d.originalBalance - d.currentBalance) / d.originalBalance) * 100))
        : 0;
    return {
      id: d.id,
      name: d.name,
      category: d.category,
      originalBalance: Number(d.originalBalance.toFixed(2)),
      currentBalance: Number(d.currentBalance.toFixed(2)),
      minPayment: Number(d.minPayment.toFixed(2)),
      apr: d.apr,
      dueDay: d.dueDay,
      paidOffPct: Number(paidOffPct.toFixed(1)),
    };
  });

  const allBills = db
    .select({
      id: recurringBills.id,
      userId: recurringBills.userId,
      name: recurringBills.name,
      category: recurringBills.category,
      amount: recurringBills.amount,
      dueDay: recurringBills.dueDay,
      frequency: recurringBills.frequency,
      isPaidCurrentPeriod: recurringBills.isPaidCurrentPeriod,
      autoPay: recurringBills.autoPay,
    })
    .from(recurringBills)
    .orderBy(asc(recurringBills.dueDay))
    .all()
    .filter((b) => sharingIds.has(b.userId))
    .map((b) => ({
      id: b.id,
      name: b.name,
      category: b.category,
      amount: b.amount,
      dueDay: b.dueDay,
      frequency: b.frequency,
      isPaidCurrentPeriod: b.isPaidCurrentPeriod,
      autoPay: b.autoPay,
    }));

  const monthTxs = db
    .select({
      userId: transactions.userId,
      txDate: transactions.txDate,
      amount: transactions.amount,
    })
    .from(transactions)
    .all()
    .filter((t) => sharingIds.has(t.userId) && t.txDate.startsWith(currentMonth) && t.amount > 0);

  const monthlySpend = Number(
    monthTxs.reduce((sum, t) => sum + t.amount, 0).toFixed(2)
  );

  // Aggregate snapshots by date across sharing household members
  const rawSnaps = db
    .select({
      userId: balanceSnapshots.userId,
      snapshotDate: balanceSnapshots.snapshotDate,
      checkingTotal: balanceSnapshots.checkingTotal,
      savingsTotal: balanceSnapshots.savingsTotal,
      debtTotal: balanceSnapshots.debtTotal,
    })
    .from(balanceSnapshots)
    .orderBy(asc(balanceSnapshots.snapshotDate))
    .all()
    .filter((s) => sharingIds.has(s.userId));

  const snapMap = new Map<
    string,
    { snapshotDate: string; checkingTotal: number; savingsTotal: number; debtTotal: number }
  >();
  for (const s of rawSnaps) {
    const existing = snapMap.get(s.snapshotDate) ?? {
      snapshotDate: s.snapshotDate,
      checkingTotal: 0,
      savingsTotal: 0,
      debtTotal: 0,
    };
    existing.checkingTotal = Number((existing.checkingTotal + s.checkingTotal).toFixed(2));
    existing.savingsTotal = Number((existing.savingsTotal + s.savingsTotal).toFixed(2));
    existing.debtTotal = Number((existing.debtTotal + s.debtTotal).toFixed(2));
    snapMap.set(s.snapshotDate, existing);
  }

  return {
    memberCount: sharingIds.size,
    totalDebt: Number(totalDebt.toFixed(2)),
    totalOriginalDebt: Number(totalOriginalDebt.toFixed(2)),
    totalPaidOff: Number(Math.max(0, totalOriginalDebt - totalDebt).toFixed(2)),
    checkingTotal: Number(checkingTotal.toFixed(2)),
    savingsTotal: Number(savingsTotal.toFixed(2)),
    netCashAvailable: Number((checkingTotal + savingsTotal).toFixed(2)),
    bufferTotal: Number(bufferTotal.toFixed(2)),
    monthlySpend,
    nextPayday: earliestNextPayday,
    debts: householdDebts,
    bills: allBills,
    snapshots: Array.from(snapMap.values()).sort((a, b) =>
      a.snapshotDate.localeCompare(b.snapshotDate)
    ),
  };
}
