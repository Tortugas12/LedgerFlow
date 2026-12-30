import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { timesheetDays, timesheetPeriods, userSettings } from "@/db/schema";
import { generatePayPeriods, getDhAllowanceForYear, type PayFrequency, type PayPeriodInfo } from "@/lib/pay-schedule";

type DayRow = typeof timesheetDays.$inferSelect;
type PeriodRow = typeof timesheetPeriods.$inferSelect;

export const totalDayHours = (d: {
  regHrs: number;
  otHrs: number;
  sickHrs: number;
  compEarnedHrs: number;
  compUsedHrs: number;
  vacHrs: number;
  dhHrs: number;
  otherHrs: number;
}): number => d.regHrs + d.otHrs + d.sickHrs + d.compEarnedHrs + d.compUsedHrs + d.vacHrs + d.dhHrs + d.otherHrs;

export const periodDatesKey = (p: { startDate: string; endDate: string }): string => `${p.startDate}|${p.endDate}`;

/**
 * Loads a user's timesheet with days matched to pay periods by DATE. Stored period numbers are
 * ignored because they go stale whenever the pay schedule changes.
 */
export function loadTimesheet(userId: string, fromYear: number, toYear: number) {
  const db = getDb();
  const saved = db.select().from(userSettings).where(eq(userSettings.userId, userId)).get();
  const settings = {
    hourlyRate: saved?.hourlyRate ?? 32.5,
    otMultiplier: saved?.otMultiplier ?? 1.5,
    estimatedTaxRate: saved?.estimatedTaxRate ?? 0.24,
    startingVacationHrs: saved?.startingVacationHrs ?? 80,
    startingSickHrs: saved?.startingSickHrs ?? 64,
    startingCompHrs: saved?.startingCompHrs ?? 16,
    vacationAccrualPerPeriod: saved?.vacationAccrualPerPeriod ?? 4.62,
    sickAccrualPerPeriod: saved?.sickAccrualPerPeriod ?? 3.69,
    dhJson: saved?.dhAllowanceByYearJson ?? '{"2026":8,"2027":16,"2028":16}',
  };
  const days = db.select().from(timesheetDays).where(eq(timesheetDays.userId, userId)).all();
  const metas = db.select().from(timesheetPeriods).where(eq(timesheetPeriods.userId, userId)).all();

  const dayYears = days.map((d) => Number(d.workDate.slice(0, 4)));
  const firstYear = dayYears.reduce((a, b) => Math.min(a, b), fromYear);
  const lastYear = dayYears.reduce((a, b) => Math.max(a, b + 1), toYear);
  const allPeriods = generatePayPeriods(
    {
      seedPayday: saved?.seedPayday ?? "2026-01-08",
      payFrequency: (saved?.payFrequency as PayFrequency) ?? "biweekly",
      periodEndDayOfWeek: saved?.periodEndDayOfWeek ?? 6,
      paydayLagDays: saved?.paydayLagDays ?? 5,
    },
    firstYear,
    lastYear
  );

  const periodByDate = new Map<string, PayPeriodInfo>();
  for (const p of allPeriods) for (const d of p.days) periodByDate.set(d, p);

  const daysByPeriod = new Map<string, DayRow[]>();
  const periodsWithHours = new Set<string>();
  for (const d of days) {
    const key = periodByDate.get(d.workDate)?.periodKey;
    if (!key) continue;
    const list = daysByPeriod.get(key);
    if (list) list.push(d);
    else daysByPeriod.set(key, [d]);
    if (totalDayHours(d) > 0) periodsWithHours.add(key);
  }

  const metaByDates = new Map<string, PeriodRow>(metas.map((m) => [periodDatesKey(m), m]));

  const sum = (pick: (d: DayRow) => number, list = days) => list.reduce((s, d) => s + pick(d), 0);
  const round = (v: number) => Number(v.toFixed(2));

  return {
    settings,
    days,
    periods: allPeriods.filter((p) => p.periodEndYear >= fromYear && p.periodEndYear <= toYear),
    periodForDate: (iso: string) => periodByDate.get(iso) ?? null,
    daysFor: (p: PayPeriodInfo) => daysByPeriod.get(p.periodKey) ?? [],
    metaFor: (p: PayPeriodInfo) => metaByDates.get(periodDatesKey(p)),
    balancesFor: (year: number) => {
      const logged = periodsWithHours.size;
      const vacAccrued = logged * settings.vacationAccrualPerPeriod;
      const sickAccrued = logged * settings.sickAccrualPerPeriod;
      const vacUsed = sum((d) => d.vacHrs);
      const sickUsed = sum((d) => d.sickHrs);
      const compEarned = sum((d) => d.compEarnedHrs);
      const compUsed = sum((d) => d.compUsedHrs);
      const dhUsed = sum(
        (d) => d.dhHrs,
        days.filter((d) => d.workDate.startsWith(String(year)))
      );
      const dhAllowance = getDhAllowanceForYear(settings.dhJson, year);
      return {
        vacation: round(settings.startingVacationHrs + vacAccrued - vacUsed),
        sick: round(settings.startingSickHrs + sickAccrued - sickUsed),
        comp: round(settings.startingCompHrs + compEarned - compUsed),
        dh: round(Math.max(0, dhAllowance - dhUsed)),
        dhAllowance,
        vacAccrued: round(vacAccrued),
        sickAccrued: round(sickAccrued),
        vacUsed: round(vacUsed),
        sickUsed: round(sickUsed),
        compEarned: round(compEarned),
        compUsed: round(compUsed),
        dhUsed: round(dhUsed),
        year,
      };
    },
  };
}
