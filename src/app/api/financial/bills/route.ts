import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { recurringBills } from "@/db/schema";
import { newId, parseBody, userRoute } from "@/lib/route";

export const dynamic = "force-dynamic";

const CreateBillSchema = z.object({
  name: z.string().trim().min(1).max(80),
  category: z.string().trim().min(1).max(40).default("Utilities"),
  amount: z.number().min(0).max(1_000_000),
  dueDay: z.number().int().min(1).max(31).default(1),
  frequency: z.enum(["monthly", "biweekly", "annual"]).default("monthly"),
  autoPay: z.boolean().optional().default(false),
});

export const POST = userRoute(async (req, user) => {
  const body = await parseBody(req, CreateBillSchema, "Those bill details are not valid.");
  const id = newId("bill");
  getDb()
    .insert(recurringBills)
    .values({ id, userId: user.id, ...body, updatedAt: new Date().toISOString() })
    .run();
  return NextResponse.json({ id, ok: true }, { status: 201 });
});
