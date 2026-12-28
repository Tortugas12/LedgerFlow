import crypto from "crypto";
import { NextResponse } from "next/server";
import { eq, and } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { userSettings, timesheetPeriods, timesheetDays } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import {
  generatePayPeriods,
  findCurrentPayPeriod,
  calcPeriodPay,
  getDhAllowanceForYear,
  groupEarningsByPayDateYear,
  type PayFrequency,
  type PeriodEarningsRow,
} from "@/lib/pay-schedule";
import { todayIsoDate } from "@/lib/format";

export const dynamic = "force-dynamic";

function uid(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

export async function GET(req: Request) {
  const user = getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const view = searchParams.get("view") || "period"; // period | monthly | yearly
  const requestedPeriod = searchParams.get("periodKey");
  const today = todayIsoDate();
  const currentYear = Number(today.slice(0, 4));
  const requestedMonth = searchParams.get("month") || today.slice(0, 7);
  const requestedYear = Number(searchParams.get("year") || currentYear);

  const db = getDb();
  const settings = db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, user.id))
    .get();

  const hourlyRate = settings?.hourlyRate ?? 32.5;
  const otMultiplier = settings?.otMultiplier ?? 1.5;
  const estimatedTaxRate = settings?.estimatedTaxRate ?? 0.24;
  const payFrequency = (settings?.payFrequency as PayFrequency) || "biweekly";
  const dhJson = settings?.dhAllowanceByYearJson || '{"2026":8,"2027":16,"2028":16}';

  const fromYear = Math.min(currentYear - 1, requestedYear - 1);
  const toYear = Math.max(currentYear + 1, requestedYear + 1);
  const periods = generatePayPeriods(
    {
      seedPayday: settings?.seedPayday || "2026-01-08",
      payFrequency,
      periodEndDayOfWeek: settings?.periodEndDayOfWeek ?? 6,
      paydayLagDays: settings?.paydayLagDays ?? 5,
    },
    fromYear,
    toYear
  );

  const savedPeriods = db
    .select()
    .from(timesheetPeriods)
    .where(eq(timesheetPeriods.userId, user.id))
    .all();

  const allUserDays = db
    .select()
    .from(timesheetDays)
    .where(eq(timesheetDays.userId, user.id))
    .all();

  const savedPeriodMap = new Map(savedPeriods.map((p) => [p.periodKey, p]));
  const daysByPeriod = new Map<string, typeof allUserDays>();
  for (const d of allUserDays) {
    const arr = daysByPeriod.get(d.periodKey) ?? [];
    arr.push(d);
    daysByPeriod.set(d.periodKey, arr);
  }

  // Banked balances
  const vacUsed = allUserDays.reduce((s, d) => s + d.vacHrs, 0);
  const sickUsed = allUserDays.reduce((s, d) => s + d.sickHrs, 0);
  const compEarned = allUserDays.reduce((s, d) => s + d.compEarnedHrs, 0);
  const compUsed = allUserDays.reduce((s, d) => s + d.compUsedHrs, 0);
  const dhYear = view === "yearly" ? requestedYear : currentYear;
  const dhUsedYear = allUserDays
    .filter((d) => d.workDate.startsWith(String(dhYear)))
    .reduce((s, d) => s + d.dhHrs, 0);
  const dhAllowance = getDhAllowanceForYear(dhJson, dhYear);
  const periodsLogged = daysByPeriod.size;

  const balances = {
    vacation: Number(
      ((settings?.startingVacationHrs ?? 80) + periodsLogged * (settings?.vacationAccrualPerPeriod ?? 4.62) - vacUsed).toFixed(2)
    ),
    sick: Number(
      ((settings?.startingSickHrs ?? 64) + periodsLogged * (settings?.sickAccrualPerPeriod ?? 3.69) - sickUsed).toFixed(2)
    ),
    comp: Number(((settings?.startingCompHrs ?? 16) + compEarned - compUsed).toFixed(2)),
    dh: Number(Math.max(0, dhAllowance - dhUsedYear).toFixed(2)),
    dhAllowance,
    vacAccrued: Number((periodsLogged * (settings?.vacationAccrualPerPeriod ?? 4.62)).toFixed(2)),
    sickAccrued: Number((periodsLogged * (settings?.sickAccrualPerPeriod ?? 3.69)).toFixed(2)),
    vacUsed: Number(vacUsed.toFixed(2)),
    sickUsed: Number(sickUsed.toFixed(2)),
    compEarned: Number(compEarned.toFixed(2)),
    compUsed: Number(compUsed.toFixed(2)),
    dhUsed: Number(dhUsedYear.toFixed(2)),
    year: dhYear,
  };

  const periodOptions = periods.map((p) => ({
    periodKey: p.periodKey,
    label: p.label,
    startDate: p.startDate,
    endDate: p.endDate,
    payDate: p.payDate,
    periodEndYear: p.periodEndYear,
    payDateYear: p.payDateYear,
  }));

  if (view === "monthly") {
    const monthPeriods = periods.filter(
      (p) => p.startDate.startsWith(requestedMonth) || p.endDate.startsWith(requestedMonth)
    );
    const monthDays = allUserDays.filter((d) => d.workDate.startsWith(requestedMonth));
    const totals = calcPeriodPay(monthDays, hourlyRate, otMultiplier, estimatedTaxRate);

    const periodSummaries = monthPeriods.map((p) => {
      const pDays = daysByPeriod.get(p.periodKey) ?? [];
      const meta = savedPeriodMap.get(p.periodKey);
      return {
        periodKey: p.periodKey,
        label: p.label,
        startDate: p.startDate,
        endDate: p.endDate,
        payDate: p.payDate,
        ...calcPeriodPay(pDays, hourlyRate, otMultiplier, estimatedTaxRate, meta?.actualNetOverride),
      };
    });

    return NextResponse.json({
      view: "monthly",
      month: requestedMonth,
      totals,
      periods: periodSummaries,
      balances,
      rates: { hourlyRate, otMultiplier, estimatedTaxRate },
    });
  }

  if (view === "yearly") {
    const earningRows: PeriodEarningsRow[] = periods.map((p) => {
      const pDays = daysByPeriod.get(p.periodKey) ?? [];
      const meta = savedPeriodMap.get(p.periodKey);
      const calc = calcPeriodPay(pDays, hourlyRate, otMultiplier, estimatedTaxRate, meta?.actualNetOverride);
      return {
        periodKey: p.periodKey,
        label: p.label,
        periodEndYear: p.periodEndYear,
        payDate: p.payDate,
        payDateYear: p.payDateYear,
        grossPay: calc.grossPay,
        effectiveNet: calc.effectiveNet,
        totalHrs: calc.totalHrs,
        regHrs: calc.regHrs,
        otHrs: calc.otHrs,
        sickHrs: calc.sickHrs,
        compEarnedHrs: calc.compEarnedHrs,
        compUsedHrs: calc.compUsedHrs,
        vacHrs: calc.vacHrs,
        dhHrs: calc.dhHrs,
      };
    });

    const w2 = groupEarningsByPayDateYear(earningRows, requestedYear);

    const monthlyBreakdown = Array.from({ length: 12 }, (_, idx) => {
      const mm = String(idx + 1).padStart(2, "0");
      const key = `${requestedYear}-${mm}`;
      const mDays = allUserDays.filter((d) => d.workDate.startsWith(key));
      const calc = calcPeriodPay(mDays, hourlyRate, otMultiplier, estimatedTaxRate);
      return {
        month: key,
        monthName: new Date(Date.UTC(requestedYear, idx, 1)).toLocaleDateString("en-US", {
          month: "short",
          timeZone: "UTC",
        }),
        ...calc,
      };
    });

    return NextResponse.json({
      view: "yearly",
      year: requestedYear,
      w2Totals: w2.totals,
      w2Periods: w2.periods,
      monthlyBreakdown,
      balances,
      rates: { hourlyRate, otMultiplier, estimatedTaxRate },
    });
  }

  // Default: single Pay Period view
  const selected =
    periods.find((p) => p.periodKey === requestedPeriod) ??
    findCurrentPayPeriod(periods, today) ??
    periods[0];

  const meta = selected ? savedPeriodMap.get(selected.periodKey) : undefined;
  const existingDays = selected ? (daysByPeriod.get(selected.periodKey) ?? []) : [];
  const dayMap = new Map(existingDays.map((d) => [d.workDate, d]));

  const days = (selected?.days ?? []).map((workDate) => {
    const saved = dayMap.get(workDate);
    return {
      workDate,
      regHrs: saved?.regHrs ?? 0,
      otHrs: saved?.otHrs ?? 0,
      sickHrs: saved?.sickHrs ?? 0,
      compEarnedHrs: saved?.compEarnedHrs ?? 0,
      compUsedHrs: saved?.compUsedHrs ?? 0,
      vacHrs: saved?.vacHrs ?? 0,
      dhHrs: saved?.dhHrs ?? 0,
      otherHrs: saved?.otherHrs ?? 0,
      note: saved?.note ?? "",
    };
  });

  const summary = calcPeriodPay(
    days,
    hourlyRate,
    otMultiplier,
    estimatedTaxRate,
    meta?.actualNetOverride
  );

  return NextResponse.json({
    view: "period",
    period: selected
      ? {
          periodKey: selected.periodKey,
          label: selected.label,
          periodEndYear: selected.periodEndYear,
          periodNumber: selected.periodNumber,
          startDate: selected.startDate,
          endDate: selected.endDate,
          payDate: selected.payDate,
          payDateYear: selected.payDateYear,
          note: meta?.note ?? "",
          actualNetOverride: meta?.actualNetOverride ?? null,
        }
      : null,
    summary,
    days,
    balances,
    periodOptions,
    rates: { hourlyRate, otMultiplier, estimatedTaxRate },
  });
}

const SaveDaySchema = z.object({
  action: z.literal("save_day"),
  periodKey: z.string().min(4),
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  regHrs: z.number().min(0).max(24),
  otHrs: z.number().min(0).max(24),
  sickHrs: z.number().min(0).max(24),
  compEarnedHrs: z.number().min(0).max(24),
  compUsedHrs: z.number().min(0).max(24),
  vacHrs: z.number().min(0).max(24),
  dhHrs: z.number().min(0).max(24),
  otherHrs: z.number().min(0).max(24),
  note: z.string().max(240).optional().default(""),
});

const SavePeriodMetaSchema = z.object({
  action: z.literal("save_period_meta"),
  periodKey: z.string().min(4),
  periodEndYear: z.number().int(),
  periodNumber: z.number().int(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  payDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  payDateYear: z.number().int(),
  actualNetOverride: z.number().nullable(),
  note: z.string().max(500).optional().default(""),
});

export async function PATCH(req: Request) {
  const user = getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  try {
    const body = await req.json();
    const db = getDb();
    const now = new Date().toISOString();

    if (body?.action === "save_day") {
      const parsed = SaveDaySchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json({ error: "Invalid day hours input." }, { status: 400 });
      }
      const d = parsed.data;
      const existing = db
        .select({ id: timesheetDays.id })
        .from(timesheetDays)
        .where(and(eq(timesheetDays.userId, user.id), eq(timesheetDays.workDate, d.workDate)))
        .get();

      if (existing) {
        db.update(timesheetDays)
          .set({
            periodKey: d.periodKey,
            regHrs: d.regHrs,
            otHrs: d.otHrs,
            sickHrs: d.sickHrs,
            compEarnedHrs: d.compEarnedHrs,
            compUsedHrs: d.compUsedHrs,
            vacHrs: d.vacHrs,
            dhHrs: d.dhHrs,
            otherHrs: d.otherHrs,
            note: d.note,
            updatedAt: now,
          })
          .where(eq(timesheetDays.id, existing.id))
          .run();
      } else {
        db.insert(timesheetDays)
          .values({
            id: uid("td"),
            userId: user.id,
            periodKey: d.periodKey,
            workDate: d.workDate,
            regHrs: d.regHrs,
            otHrs: d.otHrs,
            sickHrs: d.sickHrs,
            compEarnedHrs: d.compEarnedHrs,
            compUsedHrs: d.compUsedHrs,
            vacHrs: d.vacHrs,
            dhHrs: d.dhHrs,
            otherHrs: d.otherHrs,
            note: d.note,
            updatedAt: now,
          })
          .run();
      }
      return NextResponse.json({ ok: true });
    }

    if (body?.action === "save_period_meta") {
      const parsed = SavePeriodMetaSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json({ error: "Invalid period override input." }, { status: 400 });
      }
      const p = parsed.data;
      const existing = db
        .select({ id: timesheetPeriods.id })
        .from(timesheetPeriods)
        .where(
          and(eq(timesheetPeriods.userId, user.id), eq(timesheetPeriods.periodKey, p.periodKey))
        )
        .get();

      if (existing) {
        db.update(timesheetPeriods)
          .set({
            actualNetOverride: p.actualNetOverride,
            note: p.note,
            updatedAt: now,
          })
          .where(eq(timesheetPeriods.id, existing.id))
          .run();
      } else {
        db.insert(timesheetPeriods)
          .values({
            id: uid("tp"),
            userId: user.id,
            periodKey: p.periodKey,
            periodEndYear: p.periodEndYear,
            periodNumber: p.periodNumber,
            startDate: p.startDate,
            endDate: p.endDate,
            payDate: p.payDate,
            payDateYear: p.payDateYear,
            actualNetOverride: p.actualNetOverride,
            note: p.note,
            updatedAt: now,
          })
          .run();
      }
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unknown timesheet action." }, { status: 400 });
  } catch (err) {
    console.error("Timesheet update error:", err);
    return NextResponse.json({ error: "Failed to save timesheet changes." }, { status: 500 });
  }
}
