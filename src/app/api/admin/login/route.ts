import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyAdminPassword, setAdminSessionCookie } from "@/lib/auth";
import { ApiError, parseBody, publicRoute } from "@/lib/route";
import { assertNotThrottled, clearFailures, recordFailure } from "@/lib/throttle";

export const dynamic = "force-dynamic";

const AdminLoginSchema = z.object({ password: z.string().min(1).max(200) });
const KEY = "admin";

export const POST = publicRoute(async (req) => {
  const { password } = await parseBody(req, AdminLoginSchema, "Admin password is required.");
  assertNotThrottled(KEY);
  if (!(await verifyAdminPassword(password))) {
    recordFailure(KEY);
    throw new ApiError(401, "Invalid Admin Console password.");
  }
  clearFailures(KEY);
  await setAdminSessionCookie();
  return NextResponse.json({ ok: true });
});
