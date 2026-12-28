export type PayFrequency = "weekly" | "biweekly" | "semimonthly" | "monthly";

export interface PayScheduleConfig {
  seedPayday: string; // YYYY-MM-DD
  payFrequency: PayFrequency;
  periodEndDayOfWeek: number; // 0=Sun .. 6=Sat
  paydayLagDays: number; // days after periodEndDate that payday lands
}

export interface PayPeriodInfo {
  periodKey: string; // e.g., "2026-27"
  label: string; // ALWAYS human-friendly: "2026 — Pay Period 27"
  periodEndYear: number;
  periodNumber: number;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  payDate: string; // YYYY-MM-DD
  payDateYear: number;
  days: string[]; // array of YYYY-MM-DD from startDate..endDate
}

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

export function toIsoDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDaysIso(iso: string, days: number): string {
  const dt = parseIsoDate(iso);
  dt.setUTCDate(dt.getUTCDate() + days);
  return toIsoDate(dt);
}

export function listDaysInclusive(startIso: string, endIso: string): string[] {
  const out: string[] = [];
  let cursor = startIso;
  let guard = 0;
  while (cursor <= endIso && guard < 40) {
    out.push(cursor);
    cursor = addDaysIso(cursor, 1);
    guard += 1;
  }
  return out;
}

export function formatPeriodLabel(periodEndYear: number, periodNumber: number): string {
  return `${periodEndYear} — Pay Period ${periodNumber}`;
}

function getFixedLengthDays(freq: PayFrequency): number {
  return freq === "weekly" ? 7 : 14;
}

/**
 * Generates raw sequential pay periods covering [fromYear-1, toYear+1] anchored
 * to seedPayday and paydayLagDays, then numbers them starting at 1 for each
 * calendar year of the **Period End Date**.
 */
export function generatePayPeriods(
  config: PayScheduleConfig,
  fromYear: number,
  toYear: number
): PayPeriodInfo[] {
  const freq = config.payFrequency;
  const lag = Math.max(0, Math.round(config.paydayLagDays));
  const rawPeriods: Array<{ startDate: string; endDate: string; payDate: string }> = [];

  if (freq === "weekly" || freq === "biweekly") {
    const len = getFixedLengthDays(freq);
    const anchorEnd = addDaysIso(config.seedPayday, -lag);
    // Align anchorEnd back to periodEndDayOfWeek if shifted
    const anchorDt = parseIsoDate(anchorEnd);
    const diffDow = (anchorDt.getUTCDay() - config.periodEndDayOfWeek + 7) % 7;
    const alignedEnd = diffDow === 0 ? anchorEnd : addDaysIso(anchorEnd, -diffDow);

    const startBound = `${fromYear - 1}-12-01`;
    const endBound = `${toYear + 1}-02-01`;

    // Walk backward to startBound
    let firstEnd = alignedEnd;
    let guard = 0;
    while (firstEnd > startBound && guard < 500) {
      firstEnd = addDaysIso(firstEnd, -len);
      guard += 1;
    }

    let cursorEnd = firstEnd;
    guard = 0;
    while (cursorEnd <= endBound && guard < 600) {
      const startDate = addDaysIso(cursorEnd, -(len - 1));
      const payDate = addDaysIso(cursorEnd, lag);
      rawPeriods.push({ startDate, endDate: cursorEnd, payDate });
      cursorEnd = addDaysIso(cursorEnd, len);
      guard += 1;
    }
  } else if (freq === "semimonthly") {
    for (let year = fromYear - 1; year <= toYear + 1; year += 1) {
      for (let month = 1; month <= 12; month += 1) {
        const mm = String(month).padStart(2, "0");
        const start1 = `${year}-${mm}-01`;
        const end1 = `${year}-${mm}-15`;
        rawPeriods.push({
          startDate: start1,
          endDate: end1,
          payDate: addDaysIso(end1, lag),
        });
        const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
        const start2 = `${year}-${mm}-16`;
        const end2 = `${year}-${mm}-${String(lastDay).padStart(2, "0")}`;
        rawPeriods.push({
          startDate: start2,
          endDate: end2,
          payDate: addDaysIso(end2, lag),
        });
      }
    }
  } else {
    // monthly
    for (let year = fromYear - 1; year <= toYear + 1; year += 1) {
      for (let month = 1; month <= 12; month += 1) {
        const mm = String(month).padStart(2, "0");
        const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
        const startDate = `${year}-${mm}-01`;
        const endDate = `${year}-${mm}-${String(lastDay).padStart(2, "0")}`;
        rawPeriods.push({
          startDate,
          endDate,
          payDate: addDaysIso(endDate, lag),
        });
      }
    }
  }

  // Group and number by Period End Date calendar year, resetting to Pay Period 1 every year
  const counters = new Map<number, number>();
  const numbered: PayPeriodInfo[] = rawPeriods.map((p) => {
    const endYear = Number(p.endDate.slice(0, 4));
    const payYear = Number(p.payDate.slice(0, 4));
    const nextNum = (counters.get(endYear) ?? 0) + 1;
    counters.set(endYear, nextNum);
    return {
      periodKey: `${endYear}-${nextNum}`,
      label: formatPeriodLabel(endYear, nextNum),
      periodEndYear: endYear,
      periodNumber: nextNum,
      startDate: p.startDate,
      endDate: p.endDate,
      payDate: p.payDate,
      payDateYear: payYear,
      days: listDaysInclusive(p.startDate, p.endDate),
    };
  });

  return numbered.filter(
    (p) => p.periodEndYear >= fromYear && p.periodEndYear <= toYear
  );
}

export function findCurrentPayPeriod(
  periods: PayPeriodInfo[],
  todayIso: string
): PayPeriodInfo | null {
  const exact = periods.find((p) => todayIso >= p.startDate && todayIso <= p.endDate);
  if (exact) return exact;
  const upcoming = periods.find((p) => p.endDate >= todayIso);
  return upcoming ?? periods[periods.length - 1] ?? null;
}

export function findNextPayday(periods: PayPeriodInfo[], todayIso: string): PayPeriodInfo | null {
  const upcoming = periods.find((p) => p.payDate >= todayIso);
  return upcoming ?? periods[periods.length - 1] ?? null;
}

export interface DayHoursInput {
  regHrs: number;
  otHrs: number;
  sickHrs: number;
  compEarnedHrs: number;
  compUsedHrs: number;
  vacHrs: number;
  dhHrs: number;
  otherHrs: number;
}

export function calcDayTotalHours(day: DayHoursInput): number {
  return Number(
    (
      day.regHrs +
      day.otHrs +
      day.sickHrs +
      day.compUsedHrs +
      day.vacHrs +
      day.dhHrs +
      day.otherHrs
    ).toFixed(2)
  );
}

export function calcPeriodPay(
  days: DayHoursInput[],
  hourlyRate: number,
  otMultiplier: number,
  estimatedTaxRate: number,
  actualNetOverride?: number | null
) {
  let regHrs = 0;
  let otHrs = 0;
  let sickHrs = 0;
  let compEarnedHrs = 0;
  let compUsedHrs = 0;
  let vacHrs = 0;
  let dhHrs = 0;
  let otherHrs = 0;

  for (const d of days) {
    regHrs += d.regHrs;
    otHrs += d.otHrs;
    sickHrs += d.sickHrs;
    compEarnedHrs += d.compEarnedHrs;
    compUsedHrs += d.compUsedHrs;
    vacHrs += d.vacHrs;
    dhHrs += d.dhHrs;
    otherHrs += d.otherHrs;
  }

  const paidStraightHrs = regHrs + sickHrs + compUsedHrs + vacHrs + dhHrs + otherHrs;
  const grossPay = Number(
    (paidStraightHrs * hourlyRate + otHrs * hourlyRate * otMultiplier).toFixed(2)
  );
  const estDeductions = Number((grossPay * estimatedTaxRate).toFixed(2));
  const estNet = Number((grossPay - estDeductions).toFixed(2));
  const effectiveNet =
    actualNetOverride !== null && actualNetOverride !== undefined
      ? Number(actualNetOverride.toFixed(2))
      : estNet;

  return {
    regHrs: Number(regHrs.toFixed(2)),
    otHrs: Number(otHrs.toFixed(2)),
    sickHrs: Number(sickHrs.toFixed(2)),
    compEarnedHrs: Number(compEarnedHrs.toFixed(2)),
    compUsedHrs: Number(compUsedHrs.toFixed(2)),
    vacHrs: Number(vacHrs.toFixed(2)),
    dhHrs: Number(dhHrs.toFixed(2)),
    otherHrs: Number(otherHrs.toFixed(2)),
    totalHrs: Number((paidStraightHrs + otHrs).toFixed(2)),
    grossPay,
    estDeductions,
    estNet,
    effectiveNet,
    actualNetOverride: actualNetOverride ?? null,
  };
}

/**
 * Resolves DH (Designated Holiday) allowance for a given calendar year.
 * Defaults to 8.0 hrs for 2026 and 16.0 hrs for 2027+.
 */
export function getDhAllowanceForYear(
  dhAllowanceByYearJson: string,
  year: number
): number {
  try {
    const parsed = JSON.parse(dhAllowanceByYearJson) as Record<string, number>;
    if (typeof parsed[String(year)] === "number") {
      return parsed[String(year)];
    }
  } catch {
    // fall back below
  }
  return year >= 2027 ? 16 : 8;
}

export interface PeriodEarningsRow {
  periodKey: string;
  label: string;
  periodEndYear: number;
  payDate: string;
  payDateYear: number;
  grossPay: number;
  effectiveNet: number;
  totalHrs: number;
  regHrs: number;
  otHrs: number;
  sickHrs: number;
  compEarnedHrs: number;
  compUsedHrs: number;
  vacHrs: number;
  dhHrs: number;
}

/**
 * Groups W-2 earnings strictly by **Pay Date year** (NOT Period End Date year).
 * Example: 2026 — Pay Period 27 paid on 2027-01-07 counts in 2027 W-2 YTD.
 */
export function groupEarningsByPayDateYear(
  rows: PeriodEarningsRow[],
  w2Year: number
) {
  const included = rows.filter((r) => r.payDateYear === w2Year);
  const totals = included.reduce(
    (acc, r) => ({
      grossPay: Number((acc.grossPay + r.grossPay).toFixed(2)),
      effectiveNet: Number((acc.effectiveNet + r.effectiveNet).toFixed(2)),
      totalHrs: Number((acc.totalHrs + r.totalHrs).toFixed(2)),
      regHrs: Number((acc.regHrs + r.regHrs).toFixed(2)),
      otHrs: Number((acc.otHrs + r.otHrs).toFixed(2)),
      sickHrs: Number((acc.sickHrs + r.sickHrs).toFixed(2)),
      compEarnedHrs: Number((acc.compEarnedHrs + r.compEarnedHrs).toFixed(2)),
      compUsedHrs: Number((acc.compUsedHrs + r.compUsedHrs).toFixed(2)),
      vacHrs: Number((acc.vacHrs + r.vacHrs).toFixed(2)),
      dhHrs: Number((acc.dhHrs + r.dhHrs).toFixed(2)),
    }),
    {
      grossPay: 0,
      effectiveNet: 0,
      totalHrs: 0,
      regHrs: 0,
      otHrs: 0,
      sickHrs: 0,
      compEarnedHrs: 0,
      compUsedHrs: 0,
      vacHrs: 0,
      dhHrs: 0,
    }
  );
  return { w2Year, periods: included, totals };
}
