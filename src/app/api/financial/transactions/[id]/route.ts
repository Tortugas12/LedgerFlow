import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { transactions } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

const UpdateTxSchema = z.object({
  category: z.string().trim().min(1).max(60).optional(),
  merchant: z.string().trim().min(1).max(120).optional(),
  description: z.string().max(200).optional(),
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
  const parsed = UpdateTxSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid transaction update." }, { status: 400 });
  }

  const db = getDb();
  const existing = db
    .select({ id: transactions.id })
    .from(transactions)
    .where(and(eq(transactions.id, context.params.id), eq(transactions.userId, user.id)))
    .get();

  if (!existing) {
    return NextResponse.json({ error: "Transaction not found." }, { status: 404 });
  }

  db.update(transactions).set(parsed.data).where(eq(transactions.id, existing.id)).run();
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
    .select({ id: transactions.id })
    .from(transactions)
    .where(and(eq(transactions.id, context.params.id), eq(transactions.userId, user.id)))
    .get();

  if (!existing) {
    return NextResponse.json({ error: "Transaction not found." }, { status: 404 });
  }

  db.delete(transactions).where(eq(transactions.id, existing.id)).run();
  return NextResponse.json({ ok: true });
}
