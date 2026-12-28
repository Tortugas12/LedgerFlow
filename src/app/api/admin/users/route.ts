import crypto from "crypto";
import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { users, userSettings } from "@/db/schema";
import { isAdminAuthenticated, hashPassword } from "@/lib/auth";

export const dynamic = "force-dynamic";

const CreateUserSchema = z.object({
  username: z.string().trim().min(2).max(40).regex(/^[a-zA-Z0-9._-]+$/),
  displayName: z.string().trim().min(1).max(60),
  password: z.string().min(8).max(128),
  isHouseholdMember: z.boolean().optional().default(true),
});

/**
 * BLIND ADMIN ENDPOINT:
 * Explicitly returns ONLY identity/account management metadata.
 * ZERO financial or timesheet data is ever queried or returned.
 */
export async function GET() {
  if (!isAdminAuthenticated()) {
    return NextResponse.json({ error: "Admin authentication required." }, { status: 401 });
  }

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
}

export async function POST(req: Request) {
  if (!isAdminAuthenticated()) {
    return NextResponse.json({ error: "Admin authentication required." }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = CreateUserSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid user fields (password min 8 chars, username alphanumeric/._-)." },
        { status: 400 }
      );
    }

    const db = getDb();
    const normalizedUsername = parsed.data.username.toLowerCase();
    const existing = db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.username, normalizedUsername))
      .get();

    if (existing) {
      return NextResponse.json({ error: "Username already exists." }, { status: 409 });
    }

    const id = `usr_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const now = new Date().toISOString();

    db.insert(users)
      .values({
        id,
        username: normalizedUsername,
        displayName: parsed.data.displayName,
        passwordHash: hashPassword(parsed.data.password),
        isActive: true,
        isHouseholdMember: parsed.data.isHouseholdMember,
        theme: "financial",
        themeMode: "dark",
        createdAt: now,
        updatedAt: now,
      })
      .run();

    db.insert(userSettings).values({ userId: id, updatedAt: now }).run();

    return NextResponse.json(
      {
        user: {
          id,
          username: normalizedUsername,
          displayName: parsed.data.displayName,
          isActive: true,
          isHouseholdMember: parsed.data.isHouseholdMember,
          createdAt: now,
          updatedAt: now,
          lastLoginAt: null,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("Admin create user error:", err);
    return NextResponse.json({ error: "Could not create user." }, { status: 500 });
  }
}
