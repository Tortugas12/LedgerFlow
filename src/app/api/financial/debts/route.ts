import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { debts } from "@/db/schema";
import { recordSnapshot } from "@/lib/balances";
import { debtFields } from "@/lib/debts";
import { newId, parseBody, userRoute } from "@/lib/route";

export const dynamic = "force-dynamic";

const CreateDebtSchema = z.object({
  ...debtFields,
  category: debtFields.category.default("credit_card"),
  dueDay: debtFields.dueDay.default(15),
});

export const POST = userRoute(async (req, user) => {
  const body = await parseBody(req, CreateDebtSchema, "Please check your debt fields.");
  const id = newId("debt");
  const now = new Date().toISOString();
  getDb()
    .insert(debts)
    .values({ id, userId: user.id, ...body, sortOrder: 99, createdAt: now, updatedAt: now })
    .run();
  recordSnapshot(user.id);
  return NextResponse.json({ id, ok: true }, { status: 201 });
});
