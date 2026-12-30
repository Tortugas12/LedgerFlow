import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { recurringBills } from "@/db/schema";
import { ApiError, parseBody, userRoute } from "@/lib/route";
import { todayIsoDate } from "@/lib/format";

export const dynamic = "force-dynamic";

const UpdateBillSchema = z.object({
  isPaidCurrentPeriod: z.boolean().optional(),
  amount: z.number().min(0).max(1_000_000).optional(),
  dueDay: z.number().int().min(1).max(31).optional(),
  name: z.string().trim().min(1).max(80).optional(),
  category: z.string().trim().min(1).max(40).optional(),
  frequency: z.enum(["monthly", "biweekly", "annual"]).optional(),
  autoPay: z.boolean().optional(),
});

const owned = (userId: string, id: string) => and(eq(recurringBills.id, id), eq(recurringBills.userId, userId));

export const PATCH = userRoute(async (req, user, { id }) => {
  const db = getDb();
  if (!db.select({ id: recurringBills.id }).from(recurringBills).where(owned(user.id, id)).get()) {
    throw new ApiError(404, "Bill not found.");
  }
  const body = await parseBody(req, UpdateBillSchema, "Those bill details are not valid.");
  const paid = body.isPaidCurrentPeriod;
  db.update(recurringBills)
    .set({
      ...body,
      ...(paid === undefined ? {} : { paidOn: paid ? todayIsoDate() : null }),
      updatedAt: new Date().toISOString(),
    })
    .where(owned(user.id, id))
    .run();
  return NextResponse.json({ ok: true });
});

export const DELETE = userRoute((_req, user, { id }) => {
  const result = getDb().delete(recurringBills).where(owned(user.id, id)).run();
  if (result.changes === 0) throw new ApiError(404, "Bill not found.");
  return NextResponse.json({ ok: true });
});
