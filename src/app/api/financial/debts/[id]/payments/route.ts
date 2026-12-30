import { NextResponse } from "next/server";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { debts, debtPayments } from "@/db/schema";
import { recordSnapshot } from "@/lib/balances";
import { isoDateSchema } from "@/lib/schemas";
import { requireDebt } from "@/lib/debts";
import { ApiError, newId, parseBody, roundMoney, userRoute } from "@/lib/route";
import { formatCurrency, todayIsoDate } from "@/lib/format";

export const dynamic = "force-dynamic";

const PaymentSchema = z.object({
  amount: z.number().min(0.01).max(1_000_000),
  paymentDate: isoDateSchema.optional(),
  note: z.string().max(240).optional().default(""),
});

export const POST = userRoute(async (req, user, { id }) => {
  requireDebt(user.id, id);
  const body = await parseBody(req, PaymentSchema, "Enter a valid positive payment amount.");
  const amount = roundMoney(body.amount);
  const paymentDate = body.paymentDate ?? todayIsoDate();
  if (paymentDate > todayIsoDate()) throw new ApiError(400, "The payment date is in the future.");

  const newBalance = getDb().transaction((tx) => {
    const debt = requireDebt(user.id, id);
    if (amount > debt.currentBalance) {
      throw new ApiError(
        400,
        `Only ${formatCurrency(debt.currentBalance)} is left on this debt. If interest was added, edit the balance first.`
      );
    }
    const now = new Date().toISOString();
    const later = and(eq(debtPayments.debtId, id), gt(debtPayments.paymentDate, paymentDate));
    const next = tx
      .select()
      .from(debtPayments)
      .where(later)
      .orderBy(asc(debtPayments.paymentDate), asc(debtPayments.createdAt))
      .get();
    // A back-dated payment slots into history: work from the balance before the next payment,
    // then lower every later balance by the same amount.
    const balanceBefore = next ? next.balanceAfter + next.amount : debt.currentBalance;
    tx.insert(debtPayments)
      .values({
        id: newId("pay"),
        userId: user.id,
        debtId: id,
        paymentDate,
        amount,
        balanceAfter: roundMoney(Math.max(0, balanceBefore - amount)),
        note: body.note,
        createdAt: now,
      })
      .run();
    tx.update(debtPayments)
      .set({ balanceAfter: sql`round(max(0, ${debtPayments.balanceAfter} - ${amount}), 2)` })
      .where(later)
      .run();
    const balance = roundMoney(debt.currentBalance - amount);
    tx.update(debts).set({ currentBalance: balance, updatedAt: now }).where(eq(debts.id, id)).run();
    return balance;
  });

  recordSnapshot(user.id);
  return NextResponse.json({ ok: true, newBalance });
});

/** Removes a mistaken payment and puts its amount back on the balance. */
export const DELETE = userRoute((req, user, { id }) => {
  requireDebt(user.id, id);
  const paymentId = new URL(req.url).searchParams.get("paymentId") ?? "";
  getDb().transaction((tx) => {
    const payment = tx
      .select()
      .from(debtPayments)
      .where(and(eq(debtPayments.id, paymentId), eq(debtPayments.debtId, id)))
      .get();
    if (!payment) throw new ApiError(404, "Payment not found.");
    tx.delete(debtPayments).where(eq(debtPayments.id, paymentId)).run();
    tx.update(debtPayments)
      .set({ balanceAfter: sql`round(${debtPayments.balanceAfter} + ${payment.amount}, 2)` })
      .where(
        and(
          eq(debtPayments.debtId, id),
          sql`(${debtPayments.paymentDate}, ${debtPayments.createdAt}) > (${payment.paymentDate}, ${payment.createdAt})`
        )
      )
      .run();
    tx.update(debts)
      .set({
        currentBalance: sql`round(${debts.currentBalance} + ${payment.amount}, 2)`,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(debts.id, id))
      .run();
  });
  recordSnapshot(user.id);
  return NextResponse.json({ ok: true });
});
