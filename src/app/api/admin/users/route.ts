import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { users, userSettings } from "@/db/schema";
import { hashPasswordAsync } from "@/lib/auth";
import { ApiError, adminRoute, newId, parseBody } from "@/lib/route";

export const dynamic = "force-dynamic";

const CreateUserSchema = z.object({
  username: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[a-zA-Z0-9._-]+$/),
  displayName: z.string().trim().min(1).max(60),
  password: z.string().min(8).max(128),
  isHouseholdMember: z.boolean().optional().default(true),
});

/**
 * BLIND ADMIN ENDPOINT:
 * Explicitly returns ONLY identity/account management metadata.
 * ZERO financial or timesheet data is ever queried or returned.
 */
export const GET = adminRoute(() => {
  const db = getDb();
  const rows = db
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
    .orderBy(asc(users.username))
    .all();

  return NextResponse.json({ users: rows });
});

export const POST = adminRoute(async (req) => {
  const body = await parseBody(
    req,
    CreateUserSchema,
    "Password needs 8+ characters; username only letters, numbers, . _ -"
  );
  const username = body.username.toLowerCase();
  const passwordHash = await hashPasswordAsync(body.password);
  const db = getDb();
  if (db.select({ id: users.id }).from(users).where(eq(users.username, username)).get()) {
    throw new ApiError(409, "Username already exists.");
  }

  const now = new Date().toISOString();
  const user = {
    id: newId("usr"),
    username,
    displayName: body.displayName,
    isActive: true,
    isHouseholdMember: body.isHouseholdMember,
    createdAt: now,
    updatedAt: now,
    lastLoginAt: null,
  };
  db.transaction((tx) => {
    tx.insert(users)
      .values({ ...user, passwordHash, theme: "financial", themeMode: "dark" })
      .run();
    tx.insert(userSettings).values({ userId: user.id, updatedAt: now }).run();
  });
  return NextResponse.json({ user }, { status: 201 });
});
