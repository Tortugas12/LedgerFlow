import { NextResponse } from "next/server";
import { clearUserSessionCookie } from "@/lib/auth";
import { publicRoute } from "@/lib/route";

export const dynamic = "force-dynamic";

export const POST = publicRoute(async () => {
  await clearUserSessionCookie();
  return NextResponse.json({ ok: true });
});
