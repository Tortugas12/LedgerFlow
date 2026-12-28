import crypto from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { debts } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

const CreateDebtSchema = z.object({
  name: z.string().trim().min(1).max(80),
  category: z.enum(["credit_card", "auto", "student", "medical", "mortgage", "personal"]).default("credit_card"),
  originalBalance: z.number().min(0).max(10_000_000),
  currentBalance: z.number().min(0).max(10_000_000),
  minPayment: z.number().min(0).max(1_000_000),
  apr: z.number().min(0).max(100),
  dueDay: z.number().int().min(1).max(31).default(15),
});

export async function POST(req: Request) {
  const user = getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = CreateDebtSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Please check your debt fields." }, { status: 400 });
    }

    const db = getDb();
    const id = `debt_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const now = new Date().toISOString();

    db.insert(debts)
      .values({
        id,
        userId: user.id,
        name: parsed.data.name,
        category: parsed.data.category,
        originalBalance: parsed.data.originalBalance,
        currentBalance: parsed.data.currentBalance,
        minPayment: parsed.data.minPayment,
        apr: parsed.data.apr,
        dueDay: parsed.data.dueDay,
        sortOrder: 99,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    return NextResponse.json({ id, ok: true }, { status: 201 });
  } catch (err) {
    console.error("Create debt error:", err);
    return NextResponse.json({ error: "Could not add debt." }, { status: 500 });
  }
}
