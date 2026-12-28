import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { buildHouseholdFinancials } from "@/lib/household";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }
  const data = buildHouseholdFinancials();
  return NextResponse.json(data);
}
