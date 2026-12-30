import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { balanceSnapshots, bankAccounts, debts } from "@/db/schema";
import { todayIsoDate } from "@/lib/format";
import { newId, roundMoney } from "@/lib/route";
import type { SnapshotPoint } from "@/lib/charts";

export const ACCOUNT_TYPES = ["checking", "savings", "hysa", "cash", "credit"] as const;

/** Splits accounts into spendable cash and savings. Credit cards are neither. */
export function sumAccounts(accounts: Array<{ accountType: string; balance: number }>) {
  let checking = 0;
  let savings = 0;
  for (const a of accounts) {
    if (a.accountType === "credit") continue;
    if (a.accountType === "savings" || a.accountType === "hysa") savings += a.balance;
    else checking += a.balance;
  }
  return { checkingTotal: roundMoney(checking), savingsTotal: roundMoney(savings) };
}

/** Best guess at an account's type from its name; the user can change it later. */
export function guessAccountType(name: string): (typeof ACCOUNT_TYPES)[number] {
  if (/\b(visa|mastercard|amex|american express|discover|credit card|card)\b/i.test(name)) return "credit";
  if (/saving|hysa|money market/i.test(name)) return "savings";
  return "checking";
}

/** Saves today's totals so progress graphs build up as the user's balances change. */
export function recordSnapshot(userId: string): void {
  const db = getDb();
  const accounts = db
    .select({ accountType: bankAccounts.accountType, balance: bankAccounts.balance })
    .from(bankAccounts)
    .where(eq(bankAccounts.userId, userId))
    .all();
  const debtRows = db
    .select({ balance: debts.currentBalance })
    .from(debts)
    .where(and(eq(debts.userId, userId), eq(debts.isActive, true)))
    .all();
  const totals = { ...sumAccounts(accounts), debtTotal: roundMoney(debtRows.reduce((s, d) => s + d.balance, 0)) };
  const snapshotDate = todayIsoDate();
  const updated = db
    .update(balanceSnapshots)
    .set(totals)
    .where(and(eq(balanceSnapshots.userId, userId), eq(balanceSnapshots.snapshotDate, snapshotDate)))
    .run();
  if (updated.changes === 0) {
    db.insert(balanceSnapshots)
      .values({ id: newId("snap"), userId, snapshotDate, ...totals, createdAt: new Date().toISOString() })
      .run();
  }
}

/** Keeps every point from the last year and one per week before that. Expects date order. */
export function thinSnapshots(points: SnapshotPoint[], today: string): SnapshotPoint[] {
  const cutoff = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  const week = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / (7 * 86_400_000));
  return points.filter((p, i) => {
    const next = points[i + 1];
    return i === 0 || p.snapshotDate >= cutoff || !next || week(next.snapshotDate) !== week(p.snapshotDate);
  });
}
