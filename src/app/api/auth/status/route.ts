import { NextResponse } from "next/server";
import { count } from "drizzle-orm";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { getSessionUser, isAdminAuthenticated, hasAdminPasswordConfigured } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const db = getDb();
  const totalUsersRow = db.select({ value: count() }).from(users).get();
  const userCount = totalUsersRow?.value ?? 0;
  const user = await getSessionUser();
  const adminAuthenticated = await isAdminAuthenticated();

  return NextResponse.json({
    needsSetup: userCount === 0,
    hasAdminPassword: hasAdminPasswordConfigured(),
    user,
    adminAuthenticated,
  });
}
