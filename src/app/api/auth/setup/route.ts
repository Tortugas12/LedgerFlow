import { NextResponse } from "next/server";
import { count } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { users, userSettings } from "@/db/schema";
import { hashPasswordAsync, setAdminPasswordHash, setUserSessionCookie } from "@/lib/auth";
import { ApiError, newId, parseBody, publicRoute } from "@/lib/route";
import { seedUserDemoData } from "@/db/seed-data";

export const dynamic = "force-dynamic";

const SetupSchema = z.object({
  username: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[a-zA-Z0-9._-]+$/),
  displayName: z.string().trim().min(1).max(60),
  password: z.string().min(8).max(128),
  adminPassword: z.string().min(8).max(128),
  loadDemoData: z.boolean().optional().default(true),
});

export const POST = publicRoute(async (req) => {
  const db = getDb();
  const assertFirstRun = () => {
    if ((db.select({ value: count() }).from(users).get()?.value ?? 0) > 0) {
      throw new ApiError(409, "Setup has already been completed.");
    }
  };
  assertFirstRun();

  const body = await parseBody(req, SetupSchema, "Please check your inputs (passwords must be at least 8 characters).");
  const username = body.username.toLowerCase();
  const passwordHash = await hashPasswordAsync(body.password);
  const adminHash = await hashPasswordAsync(body.adminPassword);
  const id = newId("usr");
  const now = new Date().toISOString();

  // Checked again inside the transaction: someone else may have finished setup while we were hashing.
  db.transaction(() => {
    assertFirstRun();
    db.insert(users)
      .values({
        id,
        username,
        displayName: body.displayName,
        passwordHash,
        isActive: true,
        isHouseholdMember: true,
        theme: "financial",
        themeMode: "dark",
        createdAt: now,
        updatedAt: now,
        lastLoginAt: now,
      })
      .run();
    db.insert(userSettings).values({ userId: id, updatedAt: now }).run();
    setAdminPasswordHash(adminHash);
    if (body.loadDemoData || process.env.SEED_DEMO === "true") seedUserDemoData(id);
  });

  await setUserSessionCookie(id);
  return NextResponse.json({
    ok: true,
    user: { id, username, displayName: body.displayName, theme: "financial", themeMode: "dark" },
  });
});
