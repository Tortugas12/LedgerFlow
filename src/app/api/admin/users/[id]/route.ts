import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { endUserSessions, hashPasswordAsync } from "@/lib/auth";
import { ApiError, adminRoute, parseBody } from "@/lib/route";

export const dynamic = "force-dynamic";

const UpdateUserSchema = z.object({
  displayName: z.string().trim().min(1).max(60).optional(),
  isActive: z.boolean().optional(),
  isHouseholdMember: z.boolean().optional(),
  newPassword: z.string().min(8).max(128).optional(),
});

function requireUser(id: string): void {
  if (!getDb().select({ id: users.id }).from(users).where(eq(users.id, id)).get()) {
    throw new ApiError(404, "User not found.");
  }
}

export const PATCH = adminRoute(async (req, { id }) => {
  const { newPassword, ...fields } = await parseBody(
    req,
    UpdateUserSchema,
    "Invalid update (password must be at least 8 characters)."
  );
  requireUser(id);
  const updates: Partial<typeof users.$inferInsert> = { ...fields, updatedAt: new Date().toISOString() };
  if (newPassword) updates.passwordHash = await hashPasswordAsync(newPassword);

  const db = getDb();
  db.update(users).set(updates).where(eq(users.id, id)).run();
  if (newPassword || fields.isActive === false) await endUserSessions(id);

  const user = db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      isActive: users.isActive,
      isHouseholdMember: users.isHouseholdMember,
      createdAt: users.createdAt,
      updatedAt: users.updatedAt,
      lastLoginAt: users.lastLoginAt,
    })
    .from(users)
    .where(eq(users.id, id))
    .get();
  return NextResponse.json({ user });
});

export const DELETE = adminRoute((_req, { id }) => {
  requireUser(id);
  getDb().delete(users).where(eq(users.id, id)).run();
  return NextResponse.json({ ok: true });
});
