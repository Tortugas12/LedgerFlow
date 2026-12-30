import { NextResponse } from "next/server";
import { and, eq, gt, gte } from "drizzle-orm";
import { getDb } from "@/db";
import { transactions } from "@/db/schema";
import { detectRecurringCharges } from "@/lib/imports";
import { addDaysIso } from "@/lib/pay-schedule";
import { userRoute } from "@/lib/route";
import { todayIsoDate } from "@/lib/format";

export const dynamic = "force-dynamic";

const LOOKBACK_DAYS = 800; // long enough to see a yearly charge twice

/** Separate from the transaction list: it reads two years of data, and does not depend on the filters. */
export const GET = userRoute((_req, user) =>
  NextResponse.json({
    recurring: detectRecurringCharges(
      getDb()
        .select({
          merchant: transactions.merchant,
          amount: transactions.amount,
          txDate: transactions.txDate,
          category: transactions.category,
        })
        .from(transactions)
        .where(
          and(
            eq(transactions.userId, user.id),
            gt(transactions.amount, 0),
            gte(transactions.txDate, addDaysIso(todayIsoDate(), -LOOKBACK_DAYS))
          )
        )
        .all()
    ),
  })
);
