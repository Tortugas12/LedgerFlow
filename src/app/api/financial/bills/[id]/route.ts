import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { recurringBills } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

const UpdateBillSchema = z.object({
  isPaidCurrentPeriod: z.boolean().optional(),
  amount: z.number().min(0).max(1_000_000).optional(),
  dueDay: z.number().int().min(1).max(31).optional(),
  name: z.string().trim().min(1).max(80).optional(),
  autoPay: z.boolean().optional(),
});

export async function PATCH(
  req: Request,
  context: { params: { id: string } }
) {
  const user = getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const body = await req.json();
  const parsed = UpdateBillSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid bill update." }, { status: 400 });
  }

  const db = getDb();
  const existing = db
    .select({ id: recurringBills.id })
    .from(recurringBills)
    .where(and(eq(recurringBills.id, context.params.id), eq(recurringBills.userId, user.id)))
    .get();

  if (!existing) {
    return NextResponse.json({ error: "Bill not found." }, { status: 404 });
  }

  db.update(recurringBills)
    .set({ ...parsed.data, updatedAt: new Date().toISOString() })
    .where(eq(recurringBills.id, existing.id))
    .run();

  return NextResponse.json({ ok: true });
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
    .select({ id: recurringBills.id })
    .from(recurringBills)
    .where(and(eq(recurringBills.id, context.params.id), eq(recurringBills.userId, user.id)))
    .get();

  if (!existing) {
    return NextResponse.json({ error: "Bill not found." }, { status: 404 });
  }

  db.delete(recurringBills).where(eq(recurringBills.id, existing.id)).run();
  return NextResponse.json({ ok: true });
}
