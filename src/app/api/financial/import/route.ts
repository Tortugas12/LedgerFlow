import { NextResponse } from "next/server";
import { and, eq, gte, lte } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { transactions } from "@/db/schema";
import { parseCsv, parseOfxTransactions, type ParsedTransaction } from "@/lib/imports";
import { ApiError, newId, parseBody, userRoute } from "@/lib/route";

export const dynamic = "force-dynamic";

const ImportSchema = z.object({
  format: z.enum(["csv", "ofx"]),
  content: z.string().min(1).max(10_000_000),
  spendingSign: z.enum(["auto", "positive", "negative"]).optional().default("auto"),
});

const ROWS_PER_INSERT = 500; // SQLite allows ~32,000 values per statement

const fingerprint = (t: { txDate: string; amount: number; merchant: string; accountName: string }) =>
  `${t.txDate}|${t.amount.toFixed(2)}|${t.merchant.toLowerCase()}|${t.accountName.toLowerCase()}`;

/**
 * Leaves out rows that are already stored. Rows are counted, not just matched, so two identical
 * coffees on one day both survive the first import and neither is added again by the second.
 */
function withoutDuplicates(userId: string, items: ParsedTransaction[]): ParsedTransaction[] {
  let first = items[0].txDate;
  let last = items[0].txDate;
  for (const { txDate } of items) {
    if (txDate < first) first = txDate;
    if (txDate > last) last = txDate;
  }
  const stored = getDb()
    .select()
    .from(transactions)
    .where(and(eq(transactions.userId, userId), gte(transactions.txDate, first), lte(transactions.txDate, last)))
    .all();
  const bankIds = new Set(stored.map((t) => t.externalId).filter(Boolean));
  const remaining = new Map<string, number>();
  for (const t of stored) remaining.set(fingerprint(t), (remaining.get(fingerprint(t)) ?? 0) + 1);

  return items.filter((t) => {
    if (t.externalId) {
      if (bankIds.has(t.externalId)) return false;
      bankIds.add(t.externalId);
      return true;
    }
    const left = remaining.get(fingerprint(t)) ?? 0;
    if (left > 0) remaining.set(fingerprint(t), left - 1);
    return left === 0;
  });
}

export const POST = userRoute(async (req, user) => {
  const { format, content, spendingSign } = await parseBody(
    req,
    ImportSchema,
    "Paste CSV, TSV or OFX content (10 MB at most)."
  );
  const { items, skippedRows, flippedSigns } =
    format === "ofx"
      ? { items: parseOfxTransactions(content), skippedRows: 0, flippedSigns: false }
      : parseCsv(content, spendingSign);
  if (items.length === 0) {
    throw new ApiError(400, "No valid transactions found. The first row must name a date column and an amount column.");
  }

  const createdAt = new Date().toISOString();
  const fresh = getDb().transaction((tx) => {
    const rows = withoutDuplicates(user.id, items).map((item) => ({
      ...item,
      id: newId("tx"),
      userId: user.id,
      source: format,
      createdAt,
    }));
    for (let i = 0; i < rows.length; i += ROWS_PER_INSERT) {
      tx.insert(transactions)
        .values(rows.slice(i, i + ROWS_PER_INSERT))
        .run();
    }
    return rows.length;
  });

  return NextResponse.json({
    ok: true,
    importedCount: fresh,
    duplicateCount: items.length - fresh,
    skippedRows,
    flippedSigns,
  });
});
