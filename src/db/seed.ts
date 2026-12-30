import crypto from "crypto";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { hashPassword, setAdminPasswordHash, hasAdminPasswordConfigured } from "@/lib/auth";
import { seedUserDemoData } from "@/db/seed-data";

function main() {
  const db = getDb();
  const now = new Date().toISOString();

  if (!hasAdminPasswordConfigured()) {
    const adminPw = process.env.ADMIN_PASSWORD?.trim() || "ChangeMeAdmin!2026";
    setAdminPasswordHash(hashPassword(adminPw));
    console.log("Configured initial blind Admin password.");
  }

  let demoUser = db.select().from(users).where(eq(users.username, "demo")).get();
  if (!demoUser) {
    const id = `usr_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    db.insert(users)
      .values({
        id,
        username: "demo",
        displayName: "Demo User",
        passwordHash: hashPassword(process.env.DEMO_USER_PASSWORD || "LedgerFlowDemo!2026"),
        isActive: true,
        isHouseholdMember: true,
        theme: "financial",
        themeMode: "dark",
        createdAt: now,
        updatedAt: now,
      })
      .run();
    demoUser = db.select().from(users).where(eq(users.id, id)).get();
    console.log("Created demo user: demo");
  }

  if (demoUser) {
    seedUserDemoData(demoUser.id);
    console.log("Seeded idempotent demo data for user:", demoUser.username);
  }
}

main();
