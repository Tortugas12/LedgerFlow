import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import {
  bankAccounts,
  debts,
  debtPayments,
  recurringBills,
  transactions,
  timesheetPeriods,
  timesheetDays,
} from "@/db/schema";
import { getSessionUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const format = searchParams.get("format") || "json";
  const db = getDb();

  const userAccounts = db.select().from(bankAccounts).where(eq(bankAccounts.userId, user.id)).all();
  const userDebts = db.select().from(debts).where(eq(debts.userId, user.id)).all();
  const userPayments = db.select().from(debtPayments).where(eq(debtPayments.userId, user.id)).all();
  const userBills = db.select().from(recurringBills).where(eq(recurringBills.userId, user.id)).all();
  const userTxs = db.select().from(transactions).where(eq(transactions.userId, user.id)).all();
  const userPeriods = db
    .select()
    .from(timesheetPeriods)
    .where(eq(timesheetPeriods.userId, user.id))
    .all();
  const userDays = db.select().from(timesheetDays).where(eq(timesheetDays.userId, user.id)).all();

  if (format === "csv") {
    const header = "Date,Merchant,Category,Amount,Account,Source\n";
    const rows = userTxs
      .map(
        (t) =>
          `${t.txDate},"${t.merchant.replace(/"/g, '""')}","${t.category}",${t.amount},"${t.accountName}",${t.source}`
      )
      .join("\n");
    return new NextResponse(header + rows, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="ledgerflow-transactions.csv"',
      },
    });
  }

  const payload = {
    exportedAt: new Date().toISOString(),
    app: "LedgerFlow",
    version: "1.0.0",
    user: { username: user.username, displayName: user.displayName },
    bankAccounts: userAccounts,
    debts: userDebts,
    debtPayments: userPayments,
    recurringBills: userBills,
    transactions: userTxs,
    timesheetPeriods: userPeriods,
    timesheetDays: userDays,
  };

  return new NextResponse(JSON.stringify(payload, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="ledgerflow-backup.json"',
    },
  });
}
