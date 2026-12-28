import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { verifyPassword, setUserSessionCookie } from "@/lib/auth";

export const dynamic = "force-dynamic";

const LoginSchema = z.object({
  username: z.string().trim().min(1),
  password: z.string().min(1),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = LoginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Username and password are required." }, { status: 400 });
    }

    const db = getDb();
    const user = db
      .select()
      .from(users)
      .where(eq(users.username, parsed.data.username.toLowerCase()))
      .get();

    if (!user || !user.isActive || !verifyPassword(parsed.data.password, user.passwordHash)) {
      return NextResponse.json({ error: "Invalid username or password." }, { status: 401 });
    }

    const now = new Date().toISOString();
    db.update(users)
      .set({ lastLoginAt: now, updatedAt: now })
      .where(eq(users.id, user.id))
      .run();

    setUserSessionCookie(user.id);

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
  } catch (err) {
    console.error("Login error:", err);
    return NextResponse.json({ error: "Sign in failed." }, { status: 500 });
  }
}
