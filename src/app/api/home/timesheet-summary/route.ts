import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { userSettings, timesheetPeriods, timesheetDays } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import {
  generatePayPeriods,
  findCurrentPayPeriod,
  calcPeriodPay,
  getDhAllowanceForYear,
  type PayFrequency,
} from "@/lib/pay-schedule";
import { todayIsoDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const db = getDb();
  const settings = db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, user.id))
    .get();

  const today = todayIsoDate();
  const currentYear = Number(today.slice(0, 4));
  const payFrequency = (settings?.payFrequency as PayFrequency) || "biweekly";
  const periods = generatePayPeriods(
    {
      seedPayday: settings?.seedPayday || "2026-01-08",
      payFrequency,
      periodEndDayOfWeek: settings?.periodEndDayOfWeek ?? 6,
      paydayLagDays: settings?.paydayLagDays ?? 5,
    },
    currentYear - 1,
    currentYear + 1
  );

  const current = findCurrentPayPeriod(periods, today);
  if (!current) {
    return NextResponse.json({ currentPeriod: null });
  }

  const savedPeriod = db
    .select()
    .from(timesheetPeriods)
    .where(eq(timesheetPeriods.userId, user.id))
    .all()
    .find((p) => p.periodKey === current.periodKey);

  const allUserDays = db
    .select()
    .from(timesheetDays)
    .where(eq(timesheetDays.userId, user.id))
    .all();

  const currentDays = allUserDays.filter((d) => d.periodKey === current.periodKey);
  const hourlyRate = settings?.hourlyRate ?? 32.5;
  const otMultiplier = settings?.otMultiplier ?? 1.5;
  const estimatedTaxRate = settings?.estimatedTaxRate ?? 0.24;

  const summary = calcPeriodPay(
    currentDays,
    hourlyRate,
    otMultiplier,
    estimatedTaxRate,
    savedPeriod?.actualNetOverride
  );

  // Banked balances across YTD (using starting balances + cumulative earned/used)
  const vacUsed = allUserDays.reduce((s, d) => s + d.vacHrs, 0);
  const sickUsed = allUserDays.reduce((s, d) => s + d.sickHrs, 0);
  const compEarned = allUserDays.reduce((s, d) => s + d.compEarnedHrs, 0);
  const compUsed = allUserDays.reduce((s, d) => s + d.compUsedHrs, 0);
  const dhUsedYear = allUserDays
    .filter((d) => d.workDate.startsWith(String(currentYear)))
    .reduce((s, d) => s + d.dhHrs, 0);

  const periodsWithEntries = new Set(allUserDays.map((d) => d.periodKey)).size;
  const vacBalance = Number(
    ((settings?.startingVacationHrs ?? 80) + periodsWithEntries * (settings?.vacationAccrualPerPeriod ?? 4.62) - vacUsed).toFixed(2)
  );
  const sickBalance = Number(
    ((settings?.startingSickHrs ?? 64) + periodsWithEntries * (settings?.sickAccrualPerPeriod ?? 3.69) - sickUsed).toFixed(2)
  );
  const compBalance = Number(
    ((settings?.startingCompHrs ?? 16) + compEarned - compUsed).toFixed(2)
  );
  const dhAllowance = getDhAllowanceForYear(
    settings?.dhAllowanceByYearJson || '{"2026":8,"2027":16}',
    currentYear
  );
  const dhBalance = Number(Math.max(0, dhAllowance - dhUsedYear).toFixed(2));

  return NextResponse.json({
    currentPeriod: {
      periodKey: current.periodKey,
      label: current.label,
      startDate: current.startDate,
      endDate: current.endDate,
      payDate: current.payDate,
      ...summary,
    },
    balances: {
      vacation: vacBalance,
      sick: sickBalance,
      comp: compBalance,
      dh: dhBalance,
      dhAllowance,
      year: currentYear,
    },
  });
}
