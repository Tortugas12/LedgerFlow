import { NextResponse } from "next/server";
import { and, asc, count, desc, eq, like, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { transactions, userSettings } from "@/db/schema";
import { isoDateSchema } from "@/lib/schemas";
import { newId, parseBody, roundMoney, userRoute } from "@/lib/route";
import { todayIsoDate } from "@/lib/format";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 200;

/** Case-insensitive "contains", with % and _ matched literally. */
const contains = (
  column: typeof transactions.merchant | typeof transactions.description | typeof transactions.category,
  q: string
) => sql`${column} like ${`%${q.replace(/[\\%_]/g, "\\$&")}%`} escape '\\'`;

export const GET = userRoute((req, user) => {
  const { searchParams } = new URL(req.url);
  const today = todayIsoDate();
  const scope = searchParams.get("scope") || "month"; // month | year | all
  const month = searchParams.get("month") || today.slice(0, 7);
  const year = searchParams.get("year") || today.slice(0, 4);
  const query = (searchParams.get("q") || "").trim().slice(0, 100);
  const category = searchParams.get("category") || "";
  const offset = Math.max(0, Math.floor(Number(searchParams.get("offset"))) || 0);

  const db = getDb();
  const mine = eq(transactions.userId, user.id);
  const digits = (value: string) => value.replace(/[^\d-]/g, "");
  const inScope: SQL | undefined =
    scope === "month"
      ? and(mine, like(transactions.txDate, `${digits(month)}%`))
      : scope === "year"
        ? and(mine, like(transactions.txDate, `${digits(year)}%`))
        : mine;
  const matching = and(
    inScope,
    category ? eq(transactions.category, category) : undefined,
    query
      ? or(
          contains(transactions.merchant, query),
          contains(transactions.description, query),
          contains(transactions.category, query)
        )
      : undefined
  );

  const rows = db
    .select({
      id: transactions.id,
      txDate: transactions.txDate,
      merchant: transactions.merchant,
      description: transactions.description,
      category: transactions.category,
      amount: transactions.amount,
      accountName: transactions.accountName,
      source: transactions.source,
    })
    .from(transactions)
    .where(matching)
    .orderBy(desc(transactions.txDate), asc(transactions.id))
    .limit(PAGE_SIZE)
    .offset(offset)
    .all();
  const matchingCount = db.select({ n: count() }).from(transactions).where(matching).get()?.n ?? 0;
  // "Load more" only needs the next rows.
  if (offset > 0) return NextResponse.json({ transactions: rows, matchingCount });

  const totals = db
    .select({
      category: transactions.category,
      spend: sql<number>`sum(max(${transactions.amount}, 0))`,
      income: sql<number>`-sum(min(${transactions.amount}, 0))`,
    })
    .from(transactions)
    .where(inScope)
    .groupBy(transactions.category)
    .all();

  const settings = db.select().from(userSettings).where(eq(userSettings.userId, user.id)).get();

  return NextResponse.json({
    transactions: rows,
    matchingCount,
    summary: {
      totalSpend: roundMoney(totals.reduce((s, t) => s + t.spend, 0)),
      totalIncome: roundMoney(totals.reduce((s, t) => s + t.income, 0)),
      budget: settings?.monthlyBudget ?? 3200,
    },
    categoryBreakdown: totals
      .filter((t) => t.spend > 0)
      .map((t) => ({ category: t.category, amount: roundMoney(t.spend) }))
      .sort((a, b) => b.amount - a.amount),
    categories: db
      .selectDistinct({ category: transactions.category })
      .from(transactions)
      .where(mine)
      .orderBy(asc(transactions.category))
      .all()
      .map((c) => c.category),
    sync: {
      status: settings?.simplefinStatus || "disconnected",
      lastSyncAt: settings?.simplefinLastSyncAt ?? null,
      configured: Boolean(settings?.simplefinTokenEnc),
    },
  });
});

const CreateTxSchema = z.object({
  txDate: isoDateSchema,
  merchant: z.string().trim().min(1).max(120),
  description: z.string().max(200).optional().default(""),
  category: z.string().trim().min(1).max(60).default("Uncategorized"),
  amount: z.number().min(-100_000_000).max(100_000_000),
  accountName: z.string().trim().min(1).max(60).default("Primary Checking"),
});

export const POST = userRoute(async (req, user) => {
  const body = await parseBody(req, CreateTxSchema, "Those transaction details are not valid.");
  const id = newId("tx");
  getDb()
    .insert(transactions)
    .values({ id, userId: user.id, ...body, source: "manual", createdAt: new Date().toISOString() })
    .run();
  return NextResponse.json({ id, ok: true }, { status: 201 });
});
