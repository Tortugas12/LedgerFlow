import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { bankAccounts } from "@/db/schema";
import { ACCOUNT_TYPES, recordSnapshot } from "@/lib/balances";
import { newId, parseBody, userRoute } from "@/lib/route";

export const dynamic = "force-dynamic";

const CreateAccountSchema = z.object({
  name: z.string().trim().min(1).max(60),
  accountType: z.enum(ACCOUNT_TYPES).default("checking"),
  institution: z.string().trim().max(60).optional().default(""),
  balance: z.number().min(-100_000_000).max(100_000_000),
});

export const POST = userRoute(async (req, user) => {
  const body = await parseBody(req, CreateAccountSchema, "Those account details are not valid.");
  const id = newId("acct");
  getDb()
    .insert(bankAccounts)
    .values({ id, userId: user.id, ...body, updatedAt: new Date().toISOString() })
    .run();
  recordSnapshot(user.id);
  return NextResponse.json({ id, ok: true }, { status: 201 });
});
