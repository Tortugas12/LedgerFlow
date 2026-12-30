import { NextResponse } from "next/server";
import { clearAdminSessionCookie } from "@/lib/auth";
import { publicRoute } from "@/lib/route";

export const dynamic = "force-dynamic";

export const POST = publicRoute(async () => {
  await clearAdminSessionCookie();
  return NextResponse.json({ ok: true });
});
