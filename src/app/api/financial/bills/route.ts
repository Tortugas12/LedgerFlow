import crypto from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { recurringBills } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

const CreateBillSchema = z.object({
  name: z.string().trim().min(1).max(80),
  category: z.string().trim().min(1).max(40).default("Utilities"),
  amount: z.number().min(0).max(1_000_000),
  dueDay: z.number().int().min(1).max(31).default(1),
  frequency: z.enum(["monthly", "biweekly", "annual"]).default("monthly"),
  autoPay: z.boolean().optional().default(false),
});

export async function POST(req: Request) {
  const user = getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const body = await req.json();
  const parsed = CreateBillSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid recurring bill fields." }, { status: 400 });
  }

  const db = getDb();
  const id = `bill_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  db.insert(recurringBills)
    .values({
      id,
      userId: user.id,
      ...parsed.data,
      isPaidCurrentPeriod: false,
      updatedAt: new Date().toISOString(),
    })
    .run();

  return NextResponse.json({ id, ok: true }, { status: 201 });
}
