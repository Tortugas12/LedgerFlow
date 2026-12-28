import crypto from "crypto";
import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { debts, debtPayments } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { todayIsoDate } from "@/lib/format";

export const dynamic = "force-dynamic";

const PaymentSchema = z.object({
  amount: z.number().positive().max(1_000_000),
  paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  note: z.string().max(240).optional().default(""),
});

export async function POST(
  req: Request,
  context: { params: { id: string } }
) {
  const user = getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = PaymentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Enter a valid positive payment amount." }, { status: 400 });
    }

    const db = getDb();
    const debt = db
      .select()
      .from(debts)
      .where(and(eq(debts.id, context.params.id), eq(debts.userId, user.id)))
      .get();

    if (!debt) {
      return NextResponse.json({ error: "Debt not found." }, { status: 404 });
    }

    const now = new Date().toISOString();
    const newBalance = Number(Math.max(0, debt.currentBalance - parsed.data.amount).toFixed(2));
    const paymentDate = parsed.data.paymentDate || todayIsoDate();

    db.insert(debtPayments)
      .values({
        id: `pay_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
        userId: user.id,
        debtId: debt.id,
        paymentDate,
        amount: parsed.data.amount,
        balanceAfter: newBalance,
        note: parsed.data.note,
        createdAt: now,
      })
      .run();

    db.update(debts)
      .set({ currentBalance: newBalance, updatedAt: now })
      .where(eq(debts.id, debt.id))
      .run();

    return NextResponse.json({ ok: true, newBalance });
  } catch (err) {
    console.error("Log payment error:", err);
    return NextResponse.json({ error: "Could not log payment." }, { status: 500 });
  }
}
