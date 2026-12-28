import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyAdminPassword, setAdminSessionCookie } from "@/lib/auth";

export const dynamic = "force-dynamic";

const AdminLoginSchema = z.object({
  password: z.string().min(1),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = AdminLoginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Admin password is required." }, { status: 400 });
    }

    if (!verifyAdminPassword(parsed.data.password)) {
      return NextResponse.json({ error: "Invalid Admin Console password." }, { status: 401 });
    }

    setAdminSessionCookie();
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Admin login error:", err);
    return NextResponse.json({ error: "Admin sign in failed." }, { status: 500 });
  }
}
