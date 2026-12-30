import { NextResponse } from "next/server";
import { and, asc, eq, like, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { bankAccounts, balanceSnapshots, debts, recurringBills, transactions, userSettings } from "@/db/schema";
import { sumAccounts, thinSnapshots } from "@/lib/balances";
import { isBillPaidNow } from "@/lib/bills";
import { userRoute } from "@/lib/route";
import { generatePayPeriods, findNextPayday, type PayFrequency } from "@/lib/pay-schedule";
import { todayIsoDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export const GET = userRoute((_req, user) => {
  const db = getDb();
  const today = todayIsoDate();
  const currentMonth = today.slice(0, 7);
  const currentYear = Number(today.slice(0, 4));

  const settings = db.select().from(userSettings).where(eq(userSettings.userId, user.id)).get();

  const accounts = db
    .select()
    .from(bankAccounts)
    .where(eq(bankAccounts.userId, user.id))
    .orderBy(asc(bankAccounts.name))
    .all();

  const { checkingTotal, savingsTotal } = sumAccounts(accounts);

  const userDebts = db
    .select()
    .from(debts)
    .where(eq(debts.userId, user.id))
    .orderBy(asc(debts.currentBalance))
    .all()
    .filter((d) => d.isActive);

  const totalDebt = Number(userDebts.reduce((s, d) => s + d.currentBalance, 0).toFixed(2));
  const totalOriginalDebt = Number(userDebts.reduce((s, d) => s + d.originalBalance, 0).toFixed(2));
  const totalPaidOff = Number(Math.max(0, totalOriginalDebt - totalDebt).toFixed(2));

  const bills = db
    .select()
    .from(recurringBills)
    .where(eq(recurringBills.userId, user.id))
    .orderBy(asc(recurringBills.dueDay))
    .all()
    .map((b) => ({ ...b, isPaidCurrentPeriod: isBillPaidNow(b.frequency, b.paidOn, today) }));

  const snapshots = db
    .select({
      snapshotDate: balanceSnapshots.snapshotDate,
      checkingTotal: balanceSnapshots.checkingTotal,
      savingsTotal: balanceSnapshots.savingsTotal,
      debtTotal: balanceSnapshots.debtTotal,
    })
    .from(balanceSnapshots)
    .where(eq(balanceSnapshots.userId, user.id))
    .orderBy(asc(balanceSnapshots.snapshotDate))
    .all();

  const month = db
    .select({
      spend: sql<number>`coalesce(sum(max(${transactions.amount}, 0)), 0)`,
      income: sql<number>`coalesce(-sum(min(${transactions.amount}, 0)), 0)`,
    })
    .from(transactions)
    .where(and(eq(transactions.userId, user.id), like(transactions.txDate, `${currentMonth}%`)))
    .get();
  const monthSpend = Number((month?.spend ?? 0).toFixed(2));
  const monthIncome = Number((month?.income ?? 0).toFixed(2));
  const monthlySurplus = Number((monthIncome - monthSpend).toFixed(2));

  const strategy = (settings?.payoffStrategy === "avalanche" ? "avalanche" : "snowball") as "snowball" | "avalanche";
  const buffer = settings?.cashBuffer ?? 1000;
  const periods = generatePayPeriods(
    {
      seedPayday: settings?.seedPayday || "2026-01-08",
      payFrequency: (settings?.payFrequency as PayFrequency) || "biweekly",
      periodEndDayOfWeek: settings?.periodEndDayOfWeek ?? 6,
      paydayLagDays: settings?.paydayLagDays ?? 5,
    },
    currentYear,
    currentYear + 1
  );
  const nextPayday = findNextPayday(periods, today)?.payDate ?? null;

  return NextResponse.json({
    kpis: {
      totalDebt,
      totalOriginalDebt,
      totalPaidOff,
      checkingTotal,
      savingsTotal,
      monthlySurplus,
      monthSpend,
      monthIncome,
      monthlyBudget: settings?.monthlyBudget ?? 3200,
      cashBuffer: buffer,
      strategy,
      nextPayday,
    },
    accounts,
    debts: userDebts.map((d) => ({
      ...d,
      paidOffPct:
        d.originalBalance > 0
          ? Number(
              Math.min(100, Math.max(0, ((d.originalBalance - d.currentBalance) / d.originalBalance) * 100)).toFixed(1)
            )
          : 0,
    })),
    bills,
    snapshots: thinSnapshots(snapshots, today),
  });
});
