import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import {
  balanceSnapshots,
  bankAccounts,
  debts,
  debtPayments,
  recurringBills,
  transactions,
  timesheetPeriods,
  timesheetDays,
  userSettings,
} from "@/db/schema";
import { ApiError, newId, parseBody, userRoute } from "@/lib/route";
import { isoDateSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

const text = z.string().max(500);
const num = z.number();
const stamp = z
  .string()
  .max(40)
  .default(() => new Date().toISOString());

const BackupSchema = z.object({
  app: z.literal("LedgerFlow"),
  settings: z
    .object({
      seedPayday: isoDateSchema,
      payFrequency: z.enum(["weekly", "biweekly", "semimonthly", "monthly"]),
      periodEndDayOfWeek: num.int().min(0).max(6),
      paydayLagDays: num.int().min(0).max(30),
      hourlyRate: num,
      otMultiplier: num,
      estimatedTaxRate: num,
      dhAllowanceByYearJson: text,
      startingVacationHrs: num,
      startingSickHrs: num,
      startingCompHrs: num,
      vacationAccrualPerPeriod: num,
      sickAccrualPerPeriod: num,
      cashBuffer: num,
      payoffStrategy: z.enum(["snowball", "avalanche"]),
      monthlyBudget: num,
      shareInHousehold: z.boolean(),
    })
    .partial()
    .optional(), // backups made before settings were included
  bankAccounts: z.array(
    z.object({
      name: text,
      accountType: text,
      institution: text,
      balance: num,
      externalId: text.nullable(),
      updatedAt: stamp,
    })
  ),
  balanceSnapshots: z
    .array(
      z.object({ snapshotDate: isoDateSchema, checkingTotal: num, savingsTotal: num, debtTotal: num, createdAt: stamp })
    )
    .default([]),
  debts: z.array(
    z.object({
      id: text,
      name: text,
      category: text,
      originalBalance: num,
      currentBalance: num,
      minPayment: num,
      apr: num,
      dueDay: num.int(),
      sortOrder: num.int(),
      isActive: z.boolean(),
      createdAt: stamp,
      updatedAt: stamp,
    })
  ),
  debtPayments: z.array(
    z.object({ debtId: text, paymentDate: text, amount: num, balanceAfter: num, note: text, createdAt: stamp })
  ),
  recurringBills: z.array(
    z.object({
      name: text,
      category: text,
      amount: num,
      dueDay: num.int(),
      frequency: text,
      paidOn: isoDateSchema.nullable().optional(),
      autoPay: z.boolean(),
      updatedAt: stamp,
    })
  ),
  transactions: z.array(
    z.object({
      txDate: text,
      merchant: text,
      description: text,
      category: text,
      amount: num,
      accountName: text,
      source: text,
      externalId: text.nullable(),
      createdAt: stamp,
    })
  ),
  timesheetPeriods: z.array(
    z.object({
      periodKey: text,
      periodEndYear: num.int(),
      periodNumber: num.int(),
      startDate: isoDateSchema,
      endDate: isoDateSchema,
      payDate: isoDateSchema,
      payDateYear: num.int(),
      actualNetOverride: num.nullable(),
      note: text,
      updatedAt: stamp,
    })
  ),
  timesheetDays: z.array(
    z.object({
      periodKey: text,
      workDate: isoDateSchema,
      regHrs: num,
      otHrs: num,
      sickHrs: num,
      compEarnedHrs: num,
      compUsedHrs: num,
      vacHrs: num,
      dhHrs: num,
      otherHrs: num,
      note: text,
      updatedAt: stamp,
    })
  ),
});

/** Replaces the signed-in user's data with a JSON backup. All or nothing. */
export const POST = userRoute(async (req, user) => {
  const backup = await parseBody(req, BackupSchema, "That file is not a complete LedgerFlow JSON backup.");
  const userId = user.id;

  // Fresh IDs, so a backup can also be restored into a different account.
  const debtIds = new Map(backup.debts.map((d) => [d.id, newId("debt")]));
  if (backup.debtPayments.some((p) => !debtIds.has(p.debtId))) {
    throw new ApiError(400, "That backup is damaged: it has payments for a debt that is missing.");
  }
  const own = <T extends object>(prefix: string, rows: T[]) => rows.map((r) => ({ ...r, id: newId(prefix), userId }));

  getDb().transaction((tx) => {
    const replace = <T extends { userId: unknown }>(
      table: Parameters<typeof tx.insert>[0] & T,
      rows: Array<Record<string, unknown>>
    ) => {
      tx.delete(table)
        .where(eq(table.userId as never, userId))
        .run();
      for (let i = 0; i < rows.length; i += 500)
        tx.insert(table)
          .values(rows.slice(i, i + 500) as never)
          .run();
    };
    replace(
      debts,
      backup.debts.map((d) => ({ ...d, id: debtIds.get(d.id), userId }))
    );
    replace(
      debtPayments,
      own("pay", backup.debtPayments).map((p) => ({ ...p, debtId: debtIds.get(p.debtId) }))
    );
    replace(bankAccounts, own("acct", backup.bankAccounts));
    replace(balanceSnapshots, own("snap", backup.balanceSnapshots));
    replace(recurringBills, own("bill", backup.recurringBills));
    replace(transactions, own("tx", backup.transactions));
    replace(timesheetPeriods, own("tp", backup.timesheetPeriods));
    replace(timesheetDays, own("td", backup.timesheetDays));
    if (backup.settings && Object.keys(backup.settings).length > 0) {
      const values = { ...backup.settings, updatedAt: new Date().toISOString() };
      tx.insert(userSettings)
        .values({ userId, ...values })
        .onConflictDoUpdate({ target: userSettings.userId, set: values })
        .run();
    }
  });

  return NextResponse.json({
    ok: true,
    restored: {
      transactions: backup.transactions.length,
      debts: backup.debts.length,
      days: backup.timesheetDays.length,
    },
  });
});
