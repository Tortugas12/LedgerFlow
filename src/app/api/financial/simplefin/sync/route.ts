import { NextResponse } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { bankAccounts, transactions, userSettings } from "@/db/schema";
import { guessAccountType, recordSnapshot } from "@/lib/balances";
import { decryptSecret } from "@/lib/crypto";
import { inferCategory } from "@/lib/imports";
import { ApiError, newId, roundMoney, userRoute } from "@/lib/route";
import { fetchSimpleFinAccounts, type SimpleFinAccount } from "@/lib/simplefin";

export const dynamic = "force-dynamic";

const DAY_MS = 86_400_000;
const FIRST_SYNC_DAYS = 90; // SimpleFIN's own limit
const OVERLAP_DAYS = 14; // banks post late, so look back a little on every sync

function saveAccounts(userId: string, accounts: SimpleFinAccount[], now: string): number {
  return getDb().transaction((tx) => {
    let imported = 0;
    for (const acct of accounts) {
      const updated = tx
        .update(bankAccounts)
        .set({ balance: acct.balance, updatedAt: now })
        .where(and(eq(bankAccounts.userId, userId), eq(bankAccounts.externalId, acct.id)))
        .run();
      if (updated.changes === 0) {
        tx.insert(bankAccounts)
          .values({
            id: newId("acct"),
            userId,
            name: acct.name,
            accountType: guessAccountType(acct.name),
            institution: acct.orgName || "SimpleFIN",
            balance: acct.balance,
            externalId: acct.id,
            updatedAt: now,
          })
          .run();
      }

      for (const t of acct.transactions) {
        // Transaction IDs are unique only within an account. Rows from older versions hold the bare ID.
        const externalId = `${acct.id}:${t.id}`;
        const known = tx
          .select({ externalId: transactions.externalId, accountName: transactions.accountName })
          .from(transactions)
          .where(and(eq(transactions.userId, userId), inArray(transactions.externalId, [externalId, t.id])))
          .all()
          .some((row) => row.externalId === externalId || row.accountName === acct.name);
        if (known) continue;
        const merchant = (t.payee || t.description || "SimpleFIN").slice(0, 120);
        tx.insert(transactions)
          .values({
            id: newId("tx"),
            userId,
            txDate: new Date(t.posted * 1000).toISOString().slice(0, 10),
            merchant,
            description: t.description.slice(0, 200),
            category: t.amount > 0 ? "Income" : inferCategory(`${merchant} ${t.description}`),
            amount: t.amount === 0 ? 0 : roundMoney(-t.amount),
            accountName: acct.name,
            source: "simplefin",
            externalId,
            createdAt: now,
          })
          .run();
        imported += 1;
      }
    }
    return imported;
  });
}

export const POST = userRoute(async (_req, user) => {
  const db = getDb();
  const settings = db.select().from(userSettings).where(eq(userSettings.userId, user.id)).get();
  if (!settings?.simplefinTokenEnc) {
    throw new ApiError(400, "No SimpleFIN Bridge token configured. Add one in Settings → Bank Sync.");
  }
  const setStatus = (values: Partial<typeof userSettings.$inferInsert>) =>
    db.update(userSettings).set(values).where(eq(userSettings.userId, user.id)).run();

  try {
    let accessUrl: string;
    try {
      accessUrl = decryptSecret(settings.simplefinTokenEnc);
    } catch {
      throw new ApiError(
        502,
        "The saved bank connection cannot be read, usually because LEDGERFLOW_ENCRYPTION_KEY changed. Add a new setup token in Settings."
      );
    }
    const since = settings.simplefinLastSyncAt
      ? Math.max(
          Date.parse(settings.simplefinLastSyncAt) - OVERLAP_DAYS * DAY_MS,
          Date.now() - FIRST_SYNC_DAYS * DAY_MS
        )
      : Date.now() - FIRST_SYNC_DAYS * DAY_MS;
    const accounts = await fetchSimpleFinAccounts(accessUrl, new Date(since));
    const now = new Date().toISOString();
    const transactionsImported = saveAccounts(user.id, accounts, now);
    recordSnapshot(user.id);
    setStatus({ simplefinLastSyncAt: now, simplefinStatus: "connected", updatedAt: now });
    return NextResponse.json({ ok: true, accountsSynced: accounts.length, transactionsImported, lastSyncAt: now });
  } catch (err) {
    setStatus({ simplefinStatus: "error" });
    throw err;
  }
});
