import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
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
import { userRoute } from "@/lib/route";
import pkg from "../../../../package.json";

export const dynamic = "force-dynamic";

/** Quotes a cell and defuses text a spreadsheet would run as a formula. */
const cell = (value: string) => `"${value.replace(/^(?=[=+\-@\t])/, "'").replace(/"/g, '""')}"`;

export const GET = userRoute((req, user) => {
  const db = getDb();
  const userTxs = db.select().from(transactions).where(eq(transactions.userId, user.id)).all();

  if (new URL(req.url).searchParams.get("format") === "csv") {
    const rows = userTxs.map((t) =>
      [t.txDate, cell(t.merchant), cell(t.category), t.amount, cell(t.accountName), t.source].join(",")
    );
    return new NextResponse(["Date,Merchant,Category,Amount,Account,Source", ...rows].join("\n"), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="ledgerflow-transactions.csv"',
      },
    });
  }

  const saved = db.select().from(userSettings).where(eq(userSettings.userId, user.id)).get();
  // The bank connection never leaves the server, even encrypted.
  const settings: Partial<typeof userSettings.$inferSelect> = { ...saved };
  delete settings.userId;
  delete settings.updatedAt;
  delete settings.simplefinTokenEnc;
  delete settings.simplefinStatus;
  delete settings.simplefinLastSyncAt;

  const payload = {
    exportedAt: new Date().toISOString(),
    app: "LedgerFlow",
    version: pkg.version,
    user: { username: user.username, displayName: user.displayName },
    settings,
    bankAccounts: db.select().from(bankAccounts).where(eq(bankAccounts.userId, user.id)).all(),
    balanceSnapshots: db.select().from(balanceSnapshots).where(eq(balanceSnapshots.userId, user.id)).all(),
    debts: db.select().from(debts).where(eq(debts.userId, user.id)).all(),
    debtPayments: db.select().from(debtPayments).where(eq(debtPayments.userId, user.id)).all(),
    recurringBills: db.select().from(recurringBills).where(eq(recurringBills.userId, user.id)).all(),
    transactions: userTxs,
    timesheetPeriods: db.select().from(timesheetPeriods).where(eq(timesheetPeriods.userId, user.id)).all(),
    timesheetDays: db.select().from(timesheetDays).where(eq(timesheetDays.userId, user.id)).all(),
  };

  return new NextResponse(JSON.stringify(payload, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="ledgerflow-backup.json"',
    },
  });
});
