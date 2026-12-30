import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { verifyPasswordAsync, setUserSessionCookie } from "@/lib/auth";
import { ApiError, parseBody, publicRoute } from "@/lib/route";
import { assertNotThrottled, clearFailures, recordFailure } from "@/lib/throttle";

export const dynamic = "force-dynamic";

const LoginSchema = z.object({
  username: z.string().trim().min(1).max(100),
  password: z.string().min(1).max(200),
});

export const POST = publicRoute(async (req) => {
  const { username, password } = await parseBody(req, LoginSchema, "Username and password are required.");
  const name = username.toLowerCase();
  const key = `user:${name}`;
  assertNotThrottled(key);

  const db = getDb();
  const user = db.select().from(users).where(eq(users.username, name)).get();
  const passwordOk = await verifyPasswordAsync(password, user?.passwordHash ?? null);
  if (!user || !user.isActive || !passwordOk) {
    recordFailure(key);
    throw new ApiError(401, "Invalid username or password.");
  }
  clearFailures(key);

  const now = new Date().toISOString();
  db.update(users).set({ lastLoginAt: now, updatedAt: now }).where(eq(users.id, user.id)).run();
  await setUserSessionCookie(user.id);

  return NextResponse.json({
    ok: true,
    user: {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      isActive: user.isActive,
      isHouseholdMember: user.isHouseholdMember,
      theme: user.theme,
      themeMode: user.themeMode,
    },
  });
});
