import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { users, userSettings } from "@/db/schema";
import { parseBody, userRoute } from "@/lib/route";
import { isoDateSchema } from "@/lib/schemas";
import { encryptSecret, decryptSecret, maskSecret } from "@/lib/crypto";
import { claimSimpleFinToken } from "@/lib/simplefin";
import { sanitizeTheme, sanitizeThemeMode } from "@/lib/themes";

export const dynamic = "force-dynamic";

export const GET = userRoute((_req, user) => {
  const db = getDb();
  let settings = db.select().from(userSettings).where(eq(userSettings.userId, user.id)).get();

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
});

/** Holiday hours by year, stored as JSON text such as {"2026":8,"2027":16}. */
const dhAllowanceSchema = z.string().refine((raw) => {
  try {
    return z.record(z.string().regex(/^\d{4}$/), z.number().min(0).max(400)).safeParse(JSON.parse(raw)).success;
  } catch {
    return false;
  }
});

const UpdateSettingsSchema = z.object({
  theme: z.enum(["financial", "midnight-slate", "nordic", "emerald-terminal", "warm-paper"]).optional(),
  themeMode: z.enum(["light", "dark"]).optional(),
  displayName: z.string().trim().min(1).max(60).optional(),
  seedPayday: isoDateSchema.optional(),
  payFrequency: z.enum(["weekly", "biweekly", "semimonthly", "monthly"]).optional(),
  periodEndDayOfWeek: z.number().int().min(0).max(6).optional(),
  paydayLagDays: z.number().int().min(0).max(30).optional(),
  hourlyRate: z.number().min(0).max(1000).optional(),
  otMultiplier: z.number().min(1).max(5).optional(),
  estimatedTaxRate: z.number().min(0).max(0.65).optional(),
  dhAllowanceByYearJson: dhAllowanceSchema.optional(),
  startingVacationHrs: z.number().min(0).max(2000).optional(),
  startingSickHrs: z.number().min(0).max(2000).optional(),
  startingCompHrs: z.number().min(0).max(2000).optional(),
  vacationAccrualPerPeriod: z.number().min(0).max(80).optional(),
  sickAccrualPerPeriod: z.number().min(0).max(80).optional(),
  cashBuffer: z.number().min(0).max(1_000_000).optional(),
  payoffStrategy: z.enum(["snowball", "avalanche"]).optional(),
  monthlyBudget: z.number().min(0).max(1_000_000).optional(),
  shareInHousehold: z.boolean().optional(),
  simplefinSetupToken: z.string().max(4000).optional(),
  clearSimplefinToken: z.boolean().optional(),
});

export const PATCH = userRoute(async (req, user) => {
  const { theme, themeMode, displayName, simplefinSetupToken, clearSimplefinToken, ...fields } = await parseBody(
    req,
    UpdateSettingsSchema,
    "Some settings are not valid."
  );

  // Claim the bank token first. If the bank refuses it, nothing else is changed.
  const token = simplefinSetupToken?.trim();
  const accessUrl = token && !clearSimplefinToken ? await claimSimpleFinToken(token) : null;

  const now = new Date().toISOString();
  const settingsUpdates: Partial<typeof userSettings.$inferInsert> = { ...fields, updatedAt: now };
  if (clearSimplefinToken) {
    Object.assign(settingsUpdates, {
      simplefinTokenEnc: null,
      simplefinStatus: "disconnected",
      simplefinLastSyncAt: null,
    });
  } else if (accessUrl) {
    Object.assign(settingsUpdates, {
      simplefinTokenEnc: encryptSecret(accessUrl),
      simplefinStatus: "configured",
      simplefinLastSyncAt: null,
    });
  }

  getDb().transaction((tx) => {
    if (theme !== undefined || themeMode !== undefined || displayName !== undefined) {
      tx.update(users).set({ theme, themeMode, displayName, updatedAt: now }).where(eq(users.id, user.id)).run();
    }
    tx.insert(userSettings)
      .values({ userId: user.id, ...settingsUpdates, updatedAt: now })
      .onConflictDoUpdate({ target: userSettings.userId, set: settingsUpdates })
      .run();
  });
  return NextResponse.json({ ok: true });
});
