import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { users, userSettings } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { encryptSecret, decryptSecret, maskSecret } from "@/lib/crypto";
import { claimSimpleFinToken } from "@/lib/simplefin";
import { sanitizeTheme, sanitizeThemeMode } from "@/lib/themes";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const db = getDb();
  let settings = db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, user.id))
    .get();

  if (!settings) {
    const now = new Date().toISOString();
    db.insert(userSettings).values({ userId: user.id, updatedAt: now }).run();
    settings = db.select().from(userSettings).where(eq(userSettings.userId, user.id)).get();
  }

  let simplefinMasked = "";
  if (settings?.simplefinTokenEnc) {
    try {
      simplefinMasked = maskSecret(decryptSecret(settings.simplefinTokenEnc));
    } catch {
      simplefinMasked = "••••(configured)";
    }
  }

  return NextResponse.json({
    theme: sanitizeTheme(user.theme),
    themeMode: sanitizeThemeMode(user.themeMode),
    displayName: user.displayName,
    settings: {
      seedPayday: settings?.seedPayday ?? "2026-01-08",
      payFrequency: settings?.payFrequency ?? "biweekly",
      periodEndDayOfWeek: settings?.periodEndDayOfWeek ?? 6,
      paydayLagDays: settings?.paydayLagDays ?? 5,
      hourlyRate: settings?.hourlyRate ?? 32.5,
      otMultiplier: settings?.otMultiplier ?? 1.5,
      estimatedTaxRate: settings?.estimatedTaxRate ?? 0.24,
      dhAllowanceByYearJson: settings?.dhAllowanceByYearJson ?? '{"2026":8,"2027":16,"2028":16}',
      startingVacationHrs: settings?.startingVacationHrs ?? 80,
      startingSickHrs: settings?.startingSickHrs ?? 64,
      startingCompHrs: settings?.startingCompHrs ?? 16,
      vacationAccrualPerPeriod: settings?.vacationAccrualPerPeriod ?? 4.62,
      sickAccrualPerPeriod: settings?.sickAccrualPerPeriod ?? 3.69,
      cashBuffer: settings?.cashBuffer ?? 1000,
      payoffStrategy: settings?.payoffStrategy ?? "snowball",
      monthlyBudget: settings?.monthlyBudget ?? 3200,
      shareInHousehold: settings?.shareInHousehold ?? true,
      simplefinStatus: settings?.simplefinStatus ?? "disconnected",
      simplefinLastSyncAt: settings?.simplefinLastSyncAt ?? null,
      simplefinConfigured: Boolean(settings?.simplefinTokenEnc),
      simplefinMasked,
    },
  });
}

const UpdateSettingsSchema = z.object({
  theme: z.enum(["financial", "midnight-slate", "nordic", "emerald-terminal", "warm-paper"]).optional(),
  themeMode: z.enum(["light", "dark"]).optional(),
  displayName: z.string().trim().min(1).max(60).optional(),
  seedPayday: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  payFrequency: z.enum(["weekly", "biweekly", "semimonthly", "monthly"]).optional(),
  periodEndDayOfWeek: z.number().int().min(0).max(6).optional(),
  paydayLagDays: z.number().int().min(0).max(30).optional(),
  hourlyRate: z.number().min(0).max(1000).optional(),
  otMultiplier: z.number().min(1).max(5).optional(),
  estimatedTaxRate: z.number().min(0).max(0.65).optional(),
  dhAllowanceByYearJson: z.string().optional(),
  startingVacationHrs: z.number().min(0).max(2000).optional(),
  startingSickHrs: z.number().min(0).max(2000).optional(),
  startingCompHrs: z.number().min(0).max(2000).optional(),
  vacationAccrualPerPeriod: z.number().min(0).max(80).optional(),
  sickAccrualPerPeriod: z.number().min(0).max(80).optional(),
  cashBuffer: z.number().min(0).max(1_000_000).optional(),
  payoffStrategy: z.enum(["snowball", "avalanche"]).optional(),
  monthlyBudget: z.number().min(0).max(1_000_000).optional(),
  shareInHousehold: z.boolean().optional(),
  simplefinSetupToken: z.string().optional(),
  clearSimplefinToken: z.boolean().optional(),
});

export async function PATCH(req: Request) {
  const user = getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = UpdateSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid settings values." }, { status: 400 });
    }

    const db = getDb();
    const now = new Date().toISOString();
    const d = parsed.data;

    if (d.theme !== undefined || d.themeMode !== undefined || d.displayName !== undefined) {
      const userUpdates: Partial<typeof users.$inferInsert> = { updatedAt: now };
      if (d.theme !== undefined) userUpdates.theme = d.theme;
      if (d.themeMode !== undefined) userUpdates.themeMode = d.themeMode;
      if (d.displayName !== undefined) userUpdates.displayName = d.displayName;
      db.update(users).set(userUpdates).where(eq(users.id, user.id)).run();
    }

    const settingsUpdates: Partial<typeof userSettings.$inferInsert> = { updatedAt: now };
    if (d.seedPayday !== undefined) settingsUpdates.seedPayday = d.seedPayday;
    if (d.payFrequency !== undefined) settingsUpdates.payFrequency = d.payFrequency;
    if (d.periodEndDayOfWeek !== undefined) settingsUpdates.periodEndDayOfWeek = d.periodEndDayOfWeek;
    if (d.paydayLagDays !== undefined) settingsUpdates.paydayLagDays = d.paydayLagDays;
    if (d.hourlyRate !== undefined) settingsUpdates.hourlyRate = d.hourlyRate;
    if (d.otMultiplier !== undefined) settingsUpdates.otMultiplier = d.otMultiplier;
    if (d.estimatedTaxRate !== undefined) settingsUpdates.estimatedTaxRate = d.estimatedTaxRate;
    if (d.dhAllowanceByYearJson !== undefined) {
      JSON.parse(d.dhAllowanceByYearJson); // validate JSON
      settingsUpdates.dhAllowanceByYearJson = d.dhAllowanceByYearJson;
    }
    if (d.startingVacationHrs !== undefined) settingsUpdates.startingVacationHrs = d.startingVacationHrs;
    if (d.startingSickHrs !== undefined) settingsUpdates.startingSickHrs = d.startingSickHrs;
    if (d.startingCompHrs !== undefined) settingsUpdates.startingCompHrs = d.startingCompHrs;
    if (d.vacationAccrualPerPeriod !== undefined) {
      settingsUpdates.vacationAccrualPerPeriod = d.vacationAccrualPerPeriod;
    }
    if (d.sickAccrualPerPeriod !== undefined) {
      settingsUpdates.sickAccrualPerPeriod = d.sickAccrualPerPeriod;
    }
    if (d.cashBuffer !== undefined) settingsUpdates.cashBuffer = d.cashBuffer;
    if (d.payoffStrategy !== undefined) settingsUpdates.payoffStrategy = d.payoffStrategy;
    if (d.monthlyBudget !== undefined) settingsUpdates.monthlyBudget = d.monthlyBudget;
    if (d.shareInHousehold !== undefined) settingsUpdates.shareInHousehold = d.shareInHousehold;

    if (d.clearSimplefinToken) {
      settingsUpdates.simplefinTokenEnc = null;
      settingsUpdates.simplefinStatus = "disconnected";
    } else if (d.simplefinSetupToken && d.simplefinSetupToken.trim().length > 0) {
      const raw = d.simplefinSetupToken.trim();
      let tokenToStore = raw;
      try {
        // Attempt claiming if it's a live setup token; if offline/mock token, store encrypted raw token
        if (!raw.startsWith("http")) {
          const decoded = Buffer.from(raw, "base64").toString("utf8");
          if (decoded.startsWith("http")) {
            tokenToStore = await claimSimpleFinToken(raw);
          }
        }
      } catch {
        // keep raw token encrypted so user can inspect/retry
      }
      settingsUpdates.simplefinTokenEnc = encryptSecret(tokenToStore);
      settingsUpdates.simplefinStatus = "configured";
    }

    const exists = db
      .select({ userId: userSettings.userId })
      .from(userSettings)
      .where(eq(userSettings.userId, user.id))
      .get();

    if (exists) {
      db.update(userSettings).set(settingsUpdates).where(eq(userSettings.userId, user.id)).run();
    } else {
      db.insert(userSettings)
        .values({ userId: user.id, ...settingsUpdates, updatedAt: now })
        .run();
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Update settings error:", err);
    return NextResponse.json({ error: "Could not save settings." }, { status: 500 });
  }
}
