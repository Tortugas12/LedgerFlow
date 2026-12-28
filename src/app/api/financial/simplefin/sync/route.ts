import crypto from "crypto";
import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { bankAccounts, transactions, userSettings } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { decryptSecret } from "@/lib/crypto";
import { fetchSimpleFinAccounts } from "@/lib/simplefin";

export const dynamic = "force-dynamic";

export async function POST() {
  const user = getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const db = getDb();
  const settings = db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, user.id))
    .get();

  if (!settings?.simplefinTokenEnc) {
    return NextResponse.json(
      { error: "No SimpleFIN Bridge token configured. Add one in Settings → Bank Sync." },
      { status: 400 }
    );
  }

  try {
    const accessUrl = decryptSecret(settings.simplefinTokenEnc);
    const remoteAccounts = await fetchSimpleFinAccounts(accessUrl);
    const now = new Date().toISOString();
    let importedTx = 0;

    for (const acct of remoteAccounts) {
      const existingAcct = db
        .select()
        .from(bankAccounts)
        .where(and(eq(bankAccounts.userId, user.id), eq(bankAccounts.externalId, acct.id)))
        .get();

      if (existingAcct) {
        db.update(bankAccounts)
          .set({ balance: acct.balance, updatedAt: now })
          .where(eq(bankAccounts.id, existingAcct.id))
          .run();
      } else {
        const lower = acct.name.toLowerCase();
        const type = lower.includes("saving") || lower.includes("hysa") ? "savings" : "checking";
        db.insert(bankAccounts)
          .values({
            id: `acct_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
            userId: user.id,
            name: acct.name,
            accountType: type,
            institution: acct.orgName || "SimpleFIN",
            balance: acct.balance,
            externalId: acct.id,
            updatedAt: now,
          })
          .run();
      }

      for (const tx of acct.transactions) {
        const dup = db
          .select({ id: transactions.id })
          .from(transactions)
          .where(and(eq(transactions.userId, user.id), eq(transactions.externalId, tx.id)))
          .get();
        if (dup) continue;

        const dt = new Date((tx.posted || Date.now() / 1000) * 1000);
        const txDate = dt.toISOString().slice(0, 10);
        const amtNum = Number(tx.amount) || 0;
        db.insert(transactions)
          .values({
            id: `tx_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
            userId: user.id,
            txDate,
            merchant: (tx.payee || tx.description || "SimpleFIN").slice(0, 120),
            description: (tx.description || "").slice(0, 200),
            category: amtNum > 0 ? "Income" : "Uncategorized",
            amount: Number((-amtNum).toFixed(2)),
            accountName: acct.name,
            source: "simplefin",
            externalId: tx.id,
            createdAt: now,
          })
          .run();
        importedTx += 1;
      }
    }

    db.update(userSettings)
      .set({ simplefinLastSyncAt: now, simplefinStatus: "connected", updatedAt: now })
      .where(eq(userSettings.userId, user.id))
      .run();

    return NextResponse.json({
      ok: true,
      accountsSynced: remoteAccounts.length,
      transactionsImported: importedTx,
      lastSyncAt: now,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "SimpleFIN sync failed";
    db.update(userSettings)
      .set({ simplefinStatus: "error", updatedAt: new Date().toISOString() })
      .where(eq(userSettings.userId, user.id))
      .run();
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
