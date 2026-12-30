import crypto from "crypto";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import {
  userSettings,
  bankAccounts,
  balanceSnapshots,
  debts,
  debtPayments,
  recurringBills,
  transactions,
  timesheetPeriods,
  timesheetDays,
} from "@/db/schema";
import { generatePayPeriods, findCurrentPayPeriod } from "@/lib/pay-schedule";
import { todayIsoDate } from "@/lib/format";

function uid(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

/**
 * Idempotently seeds realistic demo financial + timesheet data for a user.
 * Never overwrites existing records if the user already has debts or bank accounts.
 */
export function seedUserDemoData(userId: string): void {
  const db = getDb();
  const now = new Date().toISOString();
  const today = todayIsoDate();
  const currentYear = Number(today.slice(0, 4));

  const existingAccounts = db
    .select({ id: bankAccounts.id })
    .from(bankAccounts)
    .where(eq(bankAccounts.userId, userId))
    .all();

  if (existingAccounts.length > 0) {
    return; // already seeded
  }

  // Ensure userSettings exists
  const existingSettings = db
    .select({ userId: userSettings.userId })
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .get();

  if (!existingSettings) {
    db.insert(userSettings)
      .values({
        userId,
        seedPayday: "2026-01-08",
        payFrequency: "biweekly",
        periodEndDayOfWeek: 6,
        paydayLagDays: 5,
        hourlyRate: 34.0,
        otMultiplier: 1.5,
        estimatedTaxRate: 0.24,
        dhAllowanceByYearJson: '{"2026":8,"2027":16,"2028":16}',
        startingVacationHrs: 72,
        startingSickHrs: 58,
        startingCompHrs: 12,
        vacationAccrualPerPeriod: 4.62,
        sickAccrualPerPeriod: 3.69,
        cashBuffer: 1200,
        payoffStrategy: "snowball",
        monthlyBudget: 3100,
        shareInHousehold: true,
        updatedAt: now,
      })
      .run();
  }

  // Bank accounts
  db.insert(bankAccounts)
    .values([
      {
        id: uid("acct"),
        userId,
        name: "Primary Checking",
        accountType: "checking",
        institution: "Local Credit Union",
        balance: 3420.5,
        updatedAt: now,
      },
      {
        id: uid("acct"),
        userId,
        name: "Emergency HYSA",
        accountType: "savings",
        institution: "Ally Bank",
        balance: 6850.0,
        updatedAt: now,
      },
      {
        id: uid("acct"),
        userId,
        name: "Household Buffer",
        accountType: "checking",
        institution: "Local Credit Union",
        balance: 1250.0,
        updatedAt: now,
      },
    ])
    .run();

  // Historical balance snapshots (18 months spanning 2025-2026 for YTD/1Y/3Y/5Y/Cumulative)
  const snapPoints: Array<[string, number, number, number]> = [
    ["2025-07-01", 2100, 3200, 29400],
    ["2025-09-01", 2450, 3650, 28100],
    ["2025-11-01", 2680, 4100, 26750],
    ["2026-01-01", 2950, 4500, 25400],
    ["2026-03-01", 3120, 4920, 24120],
    ["2026-05-01", 3400, 5280, 22650],
    ["2026-07-01", 3690, 5710, 21300],
    ["2026-09-01", 4020, 6100, 19840],
    ["2026-11-01", 4380, 6500, 18520],
    [today, 4670.5, 6850, 17420],
  ];
  db.insert(balanceSnapshots)
    .values(
      snapPoints.map(([snapshotDate, checkingTotal, savingsTotal, debtTotal]) => ({
        id: uid("snap"),
        userId,
        snapshotDate,
        checkingTotal,
        savingsTotal,
        debtTotal,
        createdAt: now,
      }))
    )
    .run();

  // Debts
  const debtRows = [
    {
      id: uid("debt"),
      name: "Chase Freedom Card",
      category: "credit_card",
      originalBalance: 4200,
      currentBalance: 1420,
      minPayment: 65,
      apr: 21.99,
      dueDay: 12,
    },
    {
      id: uid("debt"),
      name: "Dental Financing",
      category: "medical",
      originalBalance: 2800,
      currentBalance: 980,
      minPayment: 95,
      apr: 0.0,
      dueDay: 18,
    },
    {
      id: uid("debt"),
      name: "Honda Civic Auto Loan",
      category: "auto",
      originalBalance: 14500,
      currentBalance: 8620,
      minPayment: 285,
      apr: 5.49,
      dueDay: 5,
    },
    {
      id: uid("debt"),
      name: "Federal Student Loan",
      category: "student",
      originalBalance: 9800,
      currentBalance: 6400,
      minPayment: 115,
      apr: 4.5,
      dueDay: 24,
    },
  ];

  db.insert(debts)
    .values(
      debtRows.map((d, idx) => ({
        id: d.id,
        userId,
        name: d.name,
        category: d.category,
        originalBalance: d.originalBalance,
        currentBalance: d.currentBalance,
        minPayment: d.minPayment,
        apr: d.apr,
        dueDay: d.dueDay,
        sortOrder: idx,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      }))
    )
    .run();

  // Debt payment history (for History modal graphs)
  const paymentHistory: Array<{
    debtId: string;
    paymentDate: string;
    amount: number;
    balanceAfter: number;
    note: string;
  }> = [
    { debtId: debtRows[0].id, paymentDate: "2026-08-12", amount: 350, balanceAfter: 2520, note: "Snowball extra" },
    { debtId: debtRows[0].id, paymentDate: "2026-09-12", amount: 380, balanceAfter: 2140, note: "Snowball extra" },
    { debtId: debtRows[0].id, paymentDate: "2026-10-12", amount: 360, balanceAfter: 1780, note: "Monthly payoff" },
    { debtId: debtRows[0].id, paymentDate: "2026-11-12", amount: 360, balanceAfter: 1420, note: "Monthly payoff" },
    { debtId: debtRows[1].id, paymentDate: "2026-09-18", amount: 95, balanceAfter: 1170, note: "Minimum" },
    { debtId: debtRows[1].id, paymentDate: "2026-10-18", amount: 95, balanceAfter: 1075, note: "Minimum" },
    { debtId: debtRows[1].id, paymentDate: "2026-11-18", amount: 95, balanceAfter: 980, note: "Minimum" },
    { debtId: debtRows[2].id, paymentDate: "2026-09-05", amount: 285, balanceAfter: 9190, note: "Auto pay" },
    { debtId: debtRows[2].id, paymentDate: "2026-10-05", amount: 285, balanceAfter: 8905, note: "Auto pay" },
    { debtId: debtRows[2].id, paymentDate: "2026-11-05", amount: 285, balanceAfter: 8620, note: "Auto pay" },
    { debtId: debtRows[3].id, paymentDate: "2026-10-24", amount: 115, balanceAfter: 6515, note: "Auto pay" },
    { debtId: debtRows[3].id, paymentDate: "2026-11-24", amount: 115, balanceAfter: 6400, note: "Auto pay" },
  ];
  db.insert(debtPayments)
    .values(
      paymentHistory.map((p) => ({
        id: uid("pay"),
        userId,
        debtId: p.debtId,
        paymentDate: p.paymentDate,
        amount: p.amount,
        balanceAfter: p.balanceAfter,
        note: p.note,
        createdAt: now,
      }))
    )
    .run();

  // Recurring bills
  db.insert(recurringBills)
    .values([
      {
        id: uid("bill"),
        userId,
        name: "Mortgage / Rent",
        category: "Housing",
        amount: 1450,
        dueDay: 1,
        frequency: "monthly",
        isPaidCurrentPeriod: true,
        paidOn: today,
        autoPay: true,
        updatedAt: now,
      },
      {
        id: uid("bill"),
        userId,
        name: "Electric Utility",
        category: "Utilities",
        amount: 138.4,
        dueDay: 14,
        frequency: "monthly",
        isPaidCurrentPeriod: true,
        paidOn: today,
        autoPay: true,
        updatedAt: now,
      },
      {
        id: uid("bill"),
        userId,
        name: "Fiber Internet",
        category: "Utilities",
        amount: 70.0,
        dueDay: 20,
        frequency: "monthly",
        isPaidCurrentPeriod: false,
        autoPay: true,
        updatedAt: now,
      },
      {
        id: uid("bill"),
        userId,
        name: "Auto Insurance",
        category: "Insurance",
        amount: 142.0,
        dueDay: 26,
        frequency: "monthly",
        isPaidCurrentPeriod: false,
        autoPay: false,
        updatedAt: now,
      },
    ])
    .run();

  // Transactions (current month & previous month for recurring detection)
  const monthPrefix = today.slice(0, 7);
  const prevDt = new Date(Date.UTC(currentYear, Number(today.slice(5, 7)) - 2, 1));
  const prevPrefix = `${prevDt.getUTCFullYear()}-${String(prevDt.getUTCMonth() + 1).padStart(2, "0")}`;

  db.insert(transactions)
    .values([
      {
        id: uid("tx"),
        userId,
        txDate: `${monthPrefix}-02`,
        merchant: "Kroger",
        description: "Weekly groceries",
        category: "Groceries",
        amount: 148.62,
        accountName: "Primary Checking",
        source: "manual",
        createdAt: now,
      },
      {
        id: uid("tx"),
        userId,
        txDate: `${monthPrefix}-04`,
        merchant: "Marathon Gas",
        description: "Fuel fill-up",
        category: "Auto & Fuel",
        amount: 46.15,
        accountName: "Primary Checking",
        source: "manual",
        createdAt: now,
      },
      {
        id: uid("tx"),
        userId,
        txDate: `${monthPrefix}-07`,
        merchant: "Netflix",
        description: "Monthly plan",
        category: "Subscriptions",
        amount: 15.49,
        accountName: "Primary Checking",
        source: "manual",
        createdAt: now,
      },
      {
        id: uid("tx"),
        userId,
        txDate: `${monthPrefix}-09`,
        merchant: "Aldi",
        description: "Household pantry",
        category: "Groceries",
        amount: 92.34,
        accountName: "Primary Checking",
        source: "manual",
        createdAt: now,
      },
      {
        id: uid("tx"),
        userId,
        txDate: `${monthPrefix}-11`,
        merchant: "Employer Payroll",
        description: "Direct deposit",
        category: "Income",
        amount: -2140.0,
        accountName: "Primary Checking",
        source: "manual",
        createdAt: now,
      },
      {
        id: uid("tx"),
        userId,
        txDate: `${monthPrefix}-14`,
        merchant: "Electric Utility",
        description: "Monthly power bill",
        category: "Utilities",
        amount: 138.4,
        accountName: "Primary Checking",
        source: "manual",
        createdAt: now,
      },
      {
        id: uid("tx"),
        userId,
        txDate: `${monthPrefix}-16`,
        merchant: "Panera Bread",
        description: "Lunch",
        category: "Dining",
        amount: 18.75,
        accountName: "Primary Checking",
        source: "manual",
        createdAt: now,
      },
      {
        id: uid("tx"),
        userId,
        txDate: `${monthPrefix}-19`,
        merchant: "Fiber Internet",
        description: "1Gbps internet",
        category: "Utilities",
        amount: 70.0,
        accountName: "Primary Checking",
        source: "manual",
        createdAt: now,
      },
      {
        id: uid("tx"),
        userId,
        txDate: `${prevPrefix}-07`,
        merchant: "Netflix",
        description: "Monthly plan",
        category: "Subscriptions",
        amount: 15.49,
        accountName: "Primary Checking",
        source: "manual",
        createdAt: now,
      },
      {
        id: uid("tx"),
        userId,
        txDate: `${prevPrefix}-14`,
        merchant: "Electric Utility",
        description: "Monthly power bill",
        category: "Utilities",
        amount: 131.8,
        accountName: "Primary Checking",
        source: "manual",
        createdAt: now,
      },
      {
        id: uid("tx"),
        userId,
        txDate: `${prevPrefix}-19`,
        merchant: "Fiber Internet",
        description: "1Gbps internet",
        category: "Utilities",
        amount: 70.0,
        accountName: "Primary Checking",
        source: "manual",
        createdAt: now,
      },
    ])
    .run();

  // Seed recent timesheet periods (including current period)
  const periods = generatePayPeriods(
    {
      seedPayday: "2026-01-08",
      payFrequency: "biweekly",
      periodEndDayOfWeek: 6,
      paydayLagDays: 5,
    },
    currentYear,
    currentYear + 1
  );
  const current = findCurrentPayPeriod(periods, today);
  const targetPeriods = periods.filter((p) => p.endDate <= (current?.endDate ?? today)).slice(-3);

  for (const p of targetPeriods) {
    db.insert(timesheetPeriods)
      .values({
        id: uid("tp"),
        userId,
        periodKey: p.periodKey,
        periodEndYear: p.periodEndYear,
        periodNumber: p.periodNumber,
        startDate: p.startDate,
        endDate: p.endDate,
        payDate: p.payDate,
        payDateYear: p.payDateYear,
        note: p.periodKey === current?.periodKey ? "Standard bi-weekly schedule" : "",
        updatedAt: now,
      })
      .onConflictDoNothing()
      .run();

    const dayRows = p.days.map((workDate, idx) => {
      const dow = new Date(`${workDate}T00:00:00Z`).getUTCDay();
      const isWeekend = dow === 0 || dow === 6;
      const isCurrentPeriod = p.periodKey === current?.periodKey;
      return {
        id: uid("td"),
        userId,
        periodKey: p.periodKey,
        workDate,
        regHrs: isWeekend ? 0 : idx === 9 && !isCurrentPeriod ? 0 : 8,
        otHrs: !isWeekend && idx === 3 ? 2 : 0,
        sickHrs: 0,
        compEarnedHrs: !isWeekend && idx === 4 && isCurrentPeriod ? 1.5 : 0,
        compUsedHrs: 0,
        vacHrs: !isWeekend && idx === 9 && !isCurrentPeriod ? 8 : 0,
        dhHrs: 0,
        otherHrs: 0,
        note: "",
        updatedAt: now,
      };
    });

    db.insert(timesheetDays).values(dayRows).onConflictDoNothing().run();
  }
}
