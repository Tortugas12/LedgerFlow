import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { bankAccounts } from "@/db/schema";
import { ACCOUNT_TYPES, recordSnapshot } from "@/lib/balances";
import { ApiError, parseBody, userRoute } from "@/lib/route";

export const dynamic = "force-dynamic";

const UpdateAccountSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  accountType: z.enum(ACCOUNT_TYPES).optional(),
  institution: z.string().trim().max(60).optional(),
  balance: z.number().min(-100_000_000).max(100_000_000).optional(),
});

const owned = (userId: string, id: string) => and(eq(bankAccounts.id, id), eq(bankAccounts.userId, userId));

export const PATCH = userRoute(async (req, user, { id }) => {
  const db = getDb();
  if (!db.select({ id: bankAccounts.id }).from(bankAccounts).where(owned(user.id, id)).get()) {
    throw new ApiError(404, "Account not found.");
  }
  const body = await parseBody(req, UpdateAccountSchema, "Those account details are not valid.");
  db.update(bankAccounts)
    .set({ ...body, updatedAt: new Date().toISOString() })
    .where(owned(user.id, id))
    .run();
  recordSnapshot(user.id);
  return NextResponse.json({ ok: true });
});

export const DELETE = userRoute((_req, user, { id }) => {
  const result = getDb().delete(bankAccounts).where(owned(user.id, id)).run();
  if (result.changes === 0) throw new ApiError(404, "Account not found.");
  recordSnapshot(user.id);
  return NextResponse.json({ ok: true });
});
