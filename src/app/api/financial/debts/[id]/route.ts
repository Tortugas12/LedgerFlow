import { NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { debts, debtPayments } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

const UpdateDebtSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  category: z.enum(["credit_card", "auto", "student", "medical", "mortgage", "personal"]).optional(),
  originalBalance: z.number().min(0).max(10_000_000).optional(),
  currentBalance: z.number().min(0).max(10_000_000).optional(),
  minPayment: z.number().min(0).max(1_000_000).optional(),
  apr: z.number().min(0).max(100).optional(),
  dueDay: z.number().int().min(1).max(31).optional(),
});

export async function GET(
  _req: Request,
  context: { params: { id: string } }
) {
  const user = getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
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

  const payments = db
    .select()
    .from(debtPayments)
    .where(and(eq(debtPayments.debtId, debt.id), eq(debtPayments.userId, user.id)))
    .orderBy(asc(debtPayments.paymentDate))
    .all();

  return NextResponse.json({ debt, payments });
}

export async function PATCH(
  req: Request,
  context: { params: { id: string } }
) {
  const user = getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = UpdateDebtSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid debt update fields." }, { status: 400 });
    }

    const db = getDb();
    const existing = db
      .select({ id: debts.id })
      .from(debts)
      .where(and(eq(debts.id, context.params.id), eq(debts.userId, user.id)))
      .get();

    if (!existing) {
      return NextResponse.json({ error: "Debt not found." }, { status: 404 });
    }

    db.update(debts)
      .set({ ...parsed.data, updatedAt: new Date().toISOString() })
      .where(eq(debts.id, existing.id))
      .run();

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Update debt error:", err);
    return NextResponse.json({ error: "Could not update debt." }, { status: 500 });
  }
}

export async function DELETE(
  _req: Request,
  context: { params: { id: string } }
) {
  const user = getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const db = getDb();
  const existing = db
    .select({ id: debts.id })
    .from(debts)
    .where(and(eq(debts.id, context.params.id), eq(debts.userId, user.id)))
    .get();

  if (!existing) {
    return NextResponse.json({ error: "Debt not found." }, { status: 404 });
  }

  db.delete(debts).where(eq(debts.id, existing.id)).run();
  return NextResponse.json({ ok: true });
}
