import crypto from "crypto";
import { NextResponse } from "next/server";
import { count } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { users, userSettings } from "@/db/schema";
import {
  hashPassword,
  setAdminPasswordHash,
  setUserSessionCookie,
} from "@/lib/auth";
import { seedUserDemoData } from "@/db/seed-data";

export const dynamic = "force-dynamic";

const SetupSchema = z.object({
  username: z.string().trim().min(2).max(40).regex(/^[a-zA-Z0-9._-]+$/),
  displayName: z.string().trim().min(1).max(60),
  password: z.string().min(8).max(128),
  adminPassword: z.string().min(8).max(128),
  loadDemoData: z.boolean().optional().default(true),
});

export async function POST(req: Request) {
  try {
    const db = getDb();
    const total = db.select({ value: count() }).from(users).get()?.value ?? 0;
    if (total > 0) {
      return NextResponse.json(
        { error: "Setup has already been completed." },
        { status: 409 }
      );
    }

    const body = await req.json();
    const parsed = SetupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Please check your inputs (passwords must be at least 8 characters)." },
        { status: 400 }
      );
    }

    const { username, displayName, password, adminPassword, loadDemoData } = parsed.data;
    const normalizedUsername = username.toLowerCase();
    const id = `usr_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const now = new Date().toISOString();

    db.insert(users)
      .values({
        id,
        username: normalizedUsername,
        displayName,
        passwordHash: hashPassword(password),
        isActive: true,
        isHouseholdMember: true,
        theme: "financial",
        themeMode: "dark",
        createdAt: now,
        updatedAt: now,
        lastLoginAt: now,
      })
      .run();

    db.insert(userSettings)
      .values({
        userId: id,
        updatedAt: now,
      })
      .run();

    setAdminPasswordHash(adminPassword);

    if (loadDemoData || process.env.SEED_DEMO === "true") {
      seedUserDemoData(id);
    }

    setUserSessionCookie(id);

    return NextResponse.json({
      ok: true,
      user: {
        id,
        username: normalizedUsername,
        displayName,
        theme: "financial",
        themeMode: "dark",
      },
    });
  } catch (err) {
    console.error("Setup error:", err);
    return NextResponse.json({ error: "Failed to complete setup." }, { status: 500 });
  }
}
