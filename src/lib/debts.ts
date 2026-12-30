import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { debts } from "@/db/schema";
import { ApiError } from "@/lib/route";

export const debtFields = {
  name: z.string().trim().min(1).max(80),
  category: z.enum(["credit_card", "auto", "student", "medical", "mortgage", "personal"]),
  originalBalance: z.number().min(0).max(10_000_000),
  currentBalance: z.number().min(0).max(10_000_000),
  minPayment: z.number().min(0).max(1_000_000),
  apr: z.number().min(0).max(100),
  dueDay: z.number().int().min(1).max(31),
};

/** Finds a debt, treating another user's debt as if it did not exist. */
export function requireDebt(userId: string, id: string): typeof debts.$inferSelect {
  const debt = getDb()
    .select()
    .from(debts)
    .where(and(eq(debts.id, id), eq(debts.userId, userId)))
    .get();
  if (!debt) throw new ApiError(404, "Debt not found.");
  return debt;
}
