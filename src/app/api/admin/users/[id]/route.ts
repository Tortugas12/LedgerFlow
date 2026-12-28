import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { isAdminAuthenticated, hashPassword } from "@/lib/auth";

export const dynamic = "force-dynamic";

const UpdateUserSchema = z.object({
  displayName: z.string().trim().min(1).max(60).optional(),
  isActive: z.boolean().optional(),
  isHouseholdMember: z.boolean().optional(),
  newPassword: z.string().min(8).max(128).optional(),
});

export async function PATCH(
  req: Request,
  context: { params: { id: string } }
) {
  if (!isAdminAuthenticated()) {
    return NextResponse.json({ error: "Admin authentication required." }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = UpdateUserSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid update payload (password must be at least 8 characters)." },
        { status: 400 }
      );
    }

    const db = getDb();
    const existing = db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, context.params.id))
      .get();

    if (!existing) {
      return NextResponse.json({ error: "User not found." }, { status: 404 });
    }

    const now = new Date().toISOString();
    const updates: Partial<typeof users.$inferInsert> = { updatedAt: now };
    if (parsed.data.displayName !== undefined) updates.displayName = parsed.data.displayName;
    if (parsed.data.isActive !== undefined) updates.isActive = parsed.data.isActive;
    if (parsed.data.isHouseholdMember !== undefined) {
      updates.isHouseholdMember = parsed.data.isHouseholdMember;
    }
    if (parsed.data.newPassword) {
      updates.passwordHash = hashPassword(parsed.data.newPassword);
    }

    db.update(users).set(updates).where(eq(users.id, existing.id)).run();

    const updated = db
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
      .where(eq(users.id, existing.id))
      .get();

    return NextResponse.json({ user: updated });
  } catch (err) {
    console.error("Admin update user error:", err);
    return NextResponse.json({ error: "Could not update user." }, { status: 500 });
  }
}

export async function DELETE(
  _req: Request,
  context: { params: { id: string } }
) {
  if (!isAdminAuthenticated()) {
    return NextResponse.json({ error: "Admin authentication required." }, { status: 401 });
  }

  const db = getDb();
  const existing = db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, context.params.id))
    .get();

  if (!existing) {
    return NextResponse.json({ error: "User not found." }, { status: 404 });
  }

  db.delete(users).where(eq(users.id, existing.id)).run();
  return NextResponse.json({ ok: true });
}
