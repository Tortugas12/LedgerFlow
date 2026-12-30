import { and, asc, eq, gt, inArray, like, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { users, userSettings, bankAccounts, balanceSnapshots, debts, recurringBills, transactions } from "@/db/schema";
import { generatePayPeriods, findNextPayday, type PayFrequency } from "@/lib/pay-schedule";
import { todayIsoDate } from "@/lib/format";
import { isBillPaidNow } from "@/lib/bills";
import { sumAccounts, thinSnapshots } from "@/lib/balances";

export interface HouseholdSummaryPayload {
  /** False when the viewer has been left out of the household by the admin; everything else is then empty. */
  isMember: boolean;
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

export function emptyHousehold(isMember = true): HouseholdSummaryPayload {
  return {
    isMember,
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
  if (memberIds.size === 0) return emptyHousehold();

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

  const ids = [...sharingIds];
  const { checkingTotal, savingsTotal } = sumAccounts(
    db
      .select({ accountType: bankAccounts.accountType, balance: bankAccounts.balance })
      .from(bankAccounts)
      .where(inArray(bankAccounts.userId, ids))
      .all()
  );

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
    .where(and(inArray(debts.userId, ids), eq(debts.isActive, true)))
    .orderBy(asc(debts.currentBalance))
    .all();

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
      name: recurringBills.name,
      category: recurringBills.category,
      amount: recurringBills.amount,
      dueDay: recurringBills.dueDay,
      frequency: recurringBills.frequency,
      paidOn: recurringBills.paidOn,
      autoPay: recurringBills.autoPay,
    })
    .from(recurringBills)
    .where(inArray(recurringBills.userId, ids))
    .orderBy(asc(recurringBills.dueDay))
    .all()
    .map((b) => ({
      id: b.id,
      name: b.name,
      category: b.category,
      amount: b.amount,
      dueDay: b.dueDay,
      frequency: b.frequency,
      isPaidCurrentPeriod: isBillPaidNow(b.frequency, b.paidOn, today),
      autoPay: b.autoPay,
    }));

  const monthlySpend =
    db
      .select({ total: sql<number>`coalesce(sum(${transactions.amount}), 0)` })
      .from(transactions)
      .where(
        and(
          inArray(transactions.userId, ids),
          like(transactions.txDate, `${currentMonth}%`),
          gt(transactions.amount, 0)
        )
      )
      .get()?.total ?? 0;

  const rawSnaps = db
    .select({
      userId: balanceSnapshots.userId,
      snapshotDate: balanceSnapshots.snapshotDate,
      checkingTotal: balanceSnapshots.checkingTotal,
      savingsTotal: balanceSnapshots.savingsTotal,
      debtTotal: balanceSnapshots.debtTotal,
    })
    .from(balanceSnapshots)
    .where(inArray(balanceSnapshots.userId, ids))
    .orderBy(asc(balanceSnapshots.snapshotDate))
    .all();

  // Members record balances on different days, so carry each person's last known balance forward.
  // Adding up only the rows for one date would make the household total dip and jump.
  const latest = new Map<string, (typeof rawSnaps)[number]>();
  const snapshots: HouseholdSummaryPayload["snapshots"] = [];
  rawSnaps.forEach((snap, i) => {
    latest.set(snap.userId, snap);
    if (rawSnaps[i + 1]?.snapshotDate === snap.snapshotDate) return;
    const point = { snapshotDate: snap.snapshotDate, checkingTotal: 0, savingsTotal: 0, debtTotal: 0 };
    for (const v of latest.values()) {
      point.checkingTotal += v.checkingTotal;
      point.savingsTotal += v.savingsTotal;
      point.debtTotal += v.debtTotal;
    }
    point.checkingTotal = Number(point.checkingTotal.toFixed(2));
    point.savingsTotal = Number(point.savingsTotal.toFixed(2));
    point.debtTotal = Number(point.debtTotal.toFixed(2));
    snapshots.push(point);
  });

  return {
    isMember: true,
    memberCount: sharingIds.size,
    totalDebt: Number(totalDebt.toFixed(2)),
    totalOriginalDebt: Number(totalOriginalDebt.toFixed(2)),
    totalPaidOff: Number(Math.max(0, totalOriginalDebt - totalDebt).toFixed(2)),
    checkingTotal: Number(checkingTotal.toFixed(2)),
    savingsTotal: Number(savingsTotal.toFixed(2)),
    netCashAvailable: Number((checkingTotal + savingsTotal).toFixed(2)),
    bufferTotal: Number(bufferTotal.toFixed(2)),
    monthlySpend: Number(monthlySpend.toFixed(2)),
    nextPayday: earliestNextPayday,
    debts: householdDebts,
    bills: allBills,
    snapshots: thinSnapshots(snapshots, today),
  };
}
