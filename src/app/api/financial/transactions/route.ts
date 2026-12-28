import crypto from "crypto";
import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { transactions, userSettings } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { detectRecurringCharges } from "@/lib/imports";
import { todayIsoDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const scope = searchParams.get("scope") || "month"; // month | year | all
  const month = searchParams.get("month") || todayIsoDate().slice(0, 7);
  const year = searchParams.get("year") || todayIsoDate().slice(0, 4);
  const query = (searchParams.get("q") || "").trim().toLowerCase();
  const categoryFilter = searchParams.get("category") || "";

  const db = getDb();
  const settings = db
    .select({
      monthlyBudget: userSettings.monthlyBudget,
      simplefinStatus: userSettings.simplefinStatus,
      simplefinLastSyncAt: userSettings.simplefinLastSyncAt,
      simplefinTokenEnc: userSettings.simplefinTokenEnc,
    })
    .from(userSettings)
    .where(eq(userSettings.userId, user.id))
    .get();

  const allRows = db
    .select()
    .from(transactions)
    .where(eq(transactions.userId, user.id))
    .orderBy(desc(transactions.txDate))
    .all();

  const scoped = allRows.filter((tx) => {
    if (scope === "month") return tx.txDate.startsWith(month);
    if (scope === "year") return tx.txDate.startsWith(year);
    return true;
  });

  const filtered = scoped.filter((tx) => {
    if (categoryFilter && tx.category !== categoryFilter) return false;
    if (
      query &&
      !tx.merchant.toLowerCase().includes(query) &&
      !tx.description.toLowerCase().includes(query) &&
      !tx.category.toLowerCase().includes(query)
    ) {
      return false;
    }
    return true;
  });

  const categoryTotalsMap = new Map<string, number>();
  let totalSpend = 0;
  let totalIncome = 0;
  for (const tx of scoped) {
    if (tx.amount > 0) {
      totalSpend += tx.amount;
      categoryTotalsMap.set(
        tx.category,
        Number(((categoryTotalsMap.get(tx.category) ?? 0) + tx.amount).toFixed(2))
      );
    } else {
      totalIncome += Math.abs(tx.amount);
    }
  }

  const categoryBreakdown = Array.from(categoryTotalsMap.entries())
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount);

  const recurring = detectRecurringCharges(allRows);

  return NextResponse.json({
    transactions: filtered,
    summary: {
      totalSpend: Number(totalSpend.toFixed(2)),
      totalIncome: Number(totalIncome.toFixed(2)),
      budget: settings?.monthlyBudget ?? 3200,
    },
    categoryBreakdown,
    recurring,
    sync: {
      status: settings?.simplefinStatus || "disconnected",
      lastSyncAt: settings?.simplefinLastSyncAt ?? null,
      configured: Boolean(settings?.simplefinTokenEnc),
    },
  });
}

const CreateTxSchema = z.object({
  txDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  merchant: z.string().trim().min(1).max(120),
  description: z.string().max(200).optional().default(""),
  category: z.string().trim().min(1).max(60).default("Uncategorized"),
  amount: z.number(),
  accountName: z.string().trim().min(1).max(60).default("Primary Checking"),
});

export async function POST(req: Request) {
  const user = getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const body = await req.json();
  const parsed = CreateTxSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid transaction fields." }, { status: 400 });
  }

  const db = getDb();
  const id = `tx_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  db.insert(transactions)
    .values({
      id,
      userId: user.id,
      ...parsed.data,
      source: "manual",
      createdAt: new Date().toISOString(),
    })
    .run();

  return NextResponse.json({ id, ok: true }, { status: 201 });
}
