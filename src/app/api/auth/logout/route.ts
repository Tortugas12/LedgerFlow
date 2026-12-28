import { NextResponse } from "next/server";
import { clearUserSessionCookie } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST() {
  clearUserSessionCookie();
  return NextResponse.json({ ok: true });
}
