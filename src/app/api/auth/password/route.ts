import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { endUserSessions, hashPasswordAsync, verifyPasswordAsync } from "@/lib/auth";
import { ApiError, parseBody, userRoute } from "@/lib/route";
import { assertNotThrottled, clearFailures, recordFailure } from "@/lib/throttle";

export const dynamic = "force-dynamic";

const PasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(8).max(128),
});

/** Lets a signed-in user change their own password; their other devices are signed out. */
export const POST = userRoute(async (req, user) => {
  const body = await parseBody(req, PasswordSchema, "The new password must be at least 8 characters.");
  const key = `password:${user.id}`;
  assertNotThrottled(key);

  const db = getDb();
  const row = db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, user.id)).get();
  if (!(await verifyPasswordAsync(body.currentPassword, row?.hash ?? null))) {
    recordFailure(key);
    throw new ApiError(403, "Your current password is not correct.");
  }
  clearFailures(key);

  const passwordHash = await hashPasswordAsync(body.newPassword);
  db.update(users).set({ passwordHash, updatedAt: new Date().toISOString() }).where(eq(users.id, user.id)).run();
  await endUserSessions(user.id, true);
  return NextResponse.json({ ok: true });
});
