import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { timesheetPeriods, timesheetDays } from "@/db/schema";
import {
  findCurrentPayPeriod,
  calcPeriodPay,
  groupEarningsByPayDateYear,
  type PeriodEarningsRow,
} from "@/lib/pay-schedule";
import { isoDateSchema } from "@/lib/schemas";
import { ApiError, newId, parseBody, userRoute } from "@/lib/route";
import { loadTimesheet, totalDayHours } from "@/lib/timesheet";
import { todayIsoDate } from "@/lib/format";

export const dynamic = "force-dynamic";

const MIN_YEAR = 1970;
const MAX_YEAR = 2100;

export const GET = userRoute((req, user) => {
  const { searchParams } = new URL(req.url);
  const view = searchParams.get("view") || "period"; // period | monthly | yearly
  const requestedPeriod = searchParams.get("periodKey");
  const today = todayIsoDate();
  const currentYear = Number(today.slice(0, 4));
  const requestedMonth = searchParams.get("month") || today.slice(0, 7);
  const requestedYear = Number(searchParams.get("year") || currentYear);
  const monthYear = Number(requestedMonth.slice(0, 4));
  const validYear = (y: number) => Number.isInteger(y) && y >= MIN_YEAR && y <= MAX_YEAR;
  if (!validYear(requestedYear)) throw new ApiError(400, "Choose a year between 1970 and 2100.");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(requestedMonth) || !validYear(monthYear)) {
    throw new ApiError(400, "Choose a valid month.");
  }

  const wanted = view === "monthly" ? monthYear : view === "yearly" ? requestedYear : currentYear;
  const sheet = loadTimesheet(user.id, Math.min(currentYear, wanted) - 1, Math.max(currentYear, wanted) + 1);
  const { periods } = sheet;
  const { hourlyRate, otMultiplier, estimatedTaxRate } = sheet.settings;
  const balances = sheet.balancesFor(view === "yearly" ? requestedYear : currentYear);

  if (view === "monthly") {
    const monthPeriods = periods.filter(
      (p) => p.startDate.startsWith(requestedMonth) || p.endDate.startsWith(requestedMonth)
    );
    const monthDays = sheet.days.filter((d) => d.workDate.startsWith(requestedMonth));
    const totals = calcPeriodPay(monthDays, hourlyRate, otMultiplier, estimatedTaxRate);

    const periodSummaries = monthPeriods.map((p) => {
      const pDays = sheet.daysFor(p);
      const meta = sheet.metaFor(p);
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
      const pDays = sheet.daysFor(p);
      const meta = sheet.metaFor(p);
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
      const mDays = sheet.days.filter((d) => d.workDate.startsWith(key));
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
    periods.find((p) => p.periodKey === requestedPeriod) ?? findCurrentPayPeriod(periods, today) ?? periods[0];

  const meta = selected ? sheet.metaFor(selected) : undefined;
  const existingDays = selected ? sheet.daysFor(selected) : [];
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

  const summary = calcPeriodPay(days, hourlyRate, otMultiplier, estimatedTaxRate, meta?.actualNetOverride);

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
    periodOptions: periods.map((p) => ({
      periodKey: p.periodKey,
      label: p.label,
      startDate: p.startDate,
      endDate: p.endDate,
      payDate: p.payDate,
    })),
    rates: { hourlyRate, otMultiplier, estimatedTaxRate },
  });
});

const hours = z.number().min(0).max(24);

const SaveDaySchema = z.object({
  action: z.literal("save_day"),
  workDate: isoDateSchema,
  regHrs: hours,
  otHrs: hours,
  sickHrs: hours,
  compEarnedHrs: hours,
  compUsedHrs: hours,
  vacHrs: hours,
  dhHrs: hours,
  otherHrs: hours,
  note: z.string().max(240).optional().default(""),
});

const SavePeriodMetaSchema = z.object({
  action: z.literal("save_period_meta"),
  periodKey: z.string().regex(/^\d{4}-\d{1,2}$/),
  actualNetOverride: z.number().min(0).max(1_000_000).nullable(),
  note: z.string().max(500).optional().default(""),
});

const UpdateSchema = z.discriminatedUnion("action", [SaveDaySchema, SavePeriodMetaSchema]);

function saveDay(userId: string, input: z.infer<typeof SaveDaySchema>): void {
  const { workDate, regHrs, otHrs, sickHrs, compEarnedHrs, compUsedHrs, vacHrs, dhHrs, otherHrs, note } = input;
  const values = { regHrs, otHrs, sickHrs, compEarnedHrs, compUsedHrs, vacHrs, dhHrs, otherHrs, note };
  const total = totalDayHours(values);
  if (total > 24) throw new ApiError(400, `That adds up to ${Number(total.toFixed(2))} hours. A day has 24.`);

  const db = getDb();
  if (total === 0 && values.note.trim() === "") {
    // An empty day is the same as no entry; keeping it would still earn leave for the period.
    db.delete(timesheetDays)
      .where(and(eq(timesheetDays.userId, userId), eq(timesheetDays.workDate, workDate)))
      .run();
    return;
  }
  const year = Number(workDate.slice(0, 4));
  const periodKey = loadTimesheet(userId, year, year + 1).periodForDate(workDate)?.periodKey ?? "";
  const row = { ...values, periodKey, updatedAt: new Date().toISOString() };
  db.insert(timesheetDays)
    .values({ id: newId("td"), userId, workDate, ...row })
    .onConflictDoUpdate({ target: [timesheetDays.userId, timesheetDays.workDate], set: row })
    .run();
}

function savePeriodMeta(userId: string, input: z.infer<typeof SavePeriodMetaSchema>): void {
  const year = Number(input.periodKey.slice(0, 4));
  const sheet = loadTimesheet(userId, year, year);
  const period = sheet.periods.find((p) => p.periodKey === input.periodKey);
  if (!period) throw new ApiError(404, "That pay period no longer exists. Reload and try again.");

  const db = getDb();
  const existing = sheet.metaFor(period);
  const values = {
    actualNetOverride: input.actualNetOverride,
    note: input.note,
    updatedAt: new Date().toISOString(),
  };
  if (existing) {
    db.update(timesheetPeriods).set(values).where(eq(timesheetPeriods.id, existing.id)).run();
    return;
  }
  const { periodKey, periodEndYear, periodNumber, startDate, endDate, payDate, payDateYear } = period;
  db.insert(timesheetPeriods)
    .values({
      id: newId("tp"),
      userId,
      periodKey,
      periodEndYear,
      periodNumber,
      startDate,
      endDate,
      payDate,
      payDateYear,
      ...values,
    })
    .run();
}

export const PATCH = userRoute(async (req, user) => {
  const input = await parseBody(req, UpdateSchema, "Those timesheet values are not valid.");
  if (input.action === "save_day") saveDay(user.id, input);
  else savePeriodMeta(user.id, input);
  return NextResponse.json({ ok: true });
});
