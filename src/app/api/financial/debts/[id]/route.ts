import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { debts, debtPayments } from "@/db/schema";
import { recordSnapshot } from "@/lib/balances";
import { debtFields, requireDebt } from "@/lib/debts";
import { parseBody, userRoute } from "@/lib/route";

export const dynamic = "force-dynamic";

const UpdateDebtSchema = z.object(debtFields).partial();

export const GET = userRoute((_req, user, { id }) => {
  const debt = requireDebt(user.id, id);
  const payments = getDb()
    .select()
    .from(debtPayments)
    .where(eq(debtPayments.debtId, debt.id))
    .orderBy(asc(debtPayments.paymentDate), asc(debtPayments.createdAt))
    .all();
  return NextResponse.json({ debt, payments });
});

export const PATCH = userRoute(async (req, user, { id }) => {
  requireDebt(user.id, id);
  const body = await parseBody(req, UpdateDebtSchema, "Please check your debt fields.");
  getDb()
    .update(debts)
    .set({ ...body, updatedAt: new Date().toISOString() })
    .where(eq(debts.id, id))
    .run();
  recordSnapshot(user.id);
  return NextResponse.json({ ok: true });
});

export const DELETE = userRoute((_req, user, { id }) => {
  requireDebt(user.id, id);
  getDb().delete(debts).where(eq(debts.id, id)).run();
  recordSnapshot(user.id);
  return NextResponse.json({ ok: true });
});
