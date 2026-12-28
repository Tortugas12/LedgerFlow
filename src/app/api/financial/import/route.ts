import crypto from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { transactions } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { parseCsvTransactions, parseOfxTransactions } from "@/lib/imports";

export const dynamic = "force-dynamic";

const ImportSchema = z.object({
  format: z.enum(["csv", "ofx"]),
  content: z.string().min(1).max(2_000_000),
});

export async function POST(req: Request) {
  const user = getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = ImportSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Provide valid CSV/TSV or OFX content." }, { status: 400 });
    }

    const items =
      parsed.data.format === "ofx"
        ? parseOfxTransactions(parsed.data.content)
        : parseCsvTransactions(parsed.data.content);

    if (items.length === 0) {
      return NextResponse.json(
        { error: "No valid transactions found. Check date and amount columns." },
        { status: 400 }
      );
    }

    const db = getDb();
    const now = new Date().toISOString();
    db.insert(transactions)
      .values(
        items.map((item) => ({
          id: `tx_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
          userId: user.id,
          txDate: item.txDate,
          merchant: item.merchant,
          description: item.description,
          category: item.category,
          amount: item.amount,
          accountName: item.accountName,
          source: parsed.data.format,
          externalId: item.externalId ?? null,
          createdAt: now,
        }))
      )
      .run();

    return NextResponse.json({ ok: true, importedCount: items.length });
  } catch (err) {
    console.error("Import error:", err);
    return NextResponse.json({ error: "Failed to parse import file." }, { status: 500 });
  }
}
