import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { transactions } from "@/db/schema";
import { ApiError, parseBody, userRoute } from "@/lib/route";

export const dynamic = "force-dynamic";

const UpdateTxSchema = z
  .object({
    category: z.string().trim().min(1).max(60).optional(),
    merchant: z.string().trim().min(1).max(120).optional(),
    description: z.string().max(200).optional(),
  })
  .refine((v) => Object.keys(v).length > 0);

const owned = (userId: string, id: string) => and(eq(transactions.id, id), eq(transactions.userId, userId));

export const PATCH = userRoute(async (req, user, { id }) => {
  // Look the record up first so another user's ID always reads as "not found".
  const db = getDb();
  if (!db.select({ id: transactions.id }).from(transactions).where(owned(user.id, id)).get()) {
    throw new ApiError(404, "Transaction not found.");
  }
  const body = await parseBody(req, UpdateTxSchema, "That transaction update is not valid.");
  db.update(transactions).set(body).where(owned(user.id, id)).run();
  return NextResponse.json({ ok: true });
});

export const DELETE = userRoute((_req, user, { id }) => {
  const result = getDb().delete(transactions).where(owned(user.id, id)).run();
  if (result.changes === 0) throw new ApiError(404, "Transaction not found.");
  return NextResponse.json({ ok: true });
});
