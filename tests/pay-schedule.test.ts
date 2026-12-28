import { describe, it, expect } from "vitest";
import {
  generatePayPeriods,
  groupEarningsByPayDateYear,
  getDhAllowanceForYear,
  calcPeriodPay,
  type PeriodEarningsRow,
} from "@/lib/pay-schedule";

describe("pay-schedule", () => {
  it("resets pay period numbering to 1 every calendar year by Period End Date year and uses human labels", () => {
    const periods = generatePayPeriods(
      {
        seedPayday: "2026-01-08",
        payFrequency: "biweekly",
        periodEndDayOfWeek: 6,
        paydayLagDays: 5,
      },
      2026,
      2027
    );

    const p2026 = periods.filter((p) => p.periodEndYear === 2026);
    const p2027 = periods.filter((p) => p.periodEndYear === 2027);

    expect(p2026[0].periodNumber).toBe(1);
    expect(p2026[0].label).toBe("2026 — Pay Period 1");
    expect(p2026[0].label).not.toContain("PP");

    expect(p2027[0].periodNumber).toBe(1);
    expect(p2027[0].label).toBe("2027 — Pay Period 1");
    expect(p2027[0].endDate.startsWith("2027-")).toBe(true);

    // Every period in 2026 must have endDate in 2026
    for (const p of p2026) {
      expect(p.endDate.startsWith("2026-")).toBe(true);
      expect(p.label).toBe(`2026 — Pay Period ${p.periodNumber}`);
    }
  });

  it("groups W-2 earnings strictly by Pay Date year (e.g. 2026 PP27 paid Jan 7 2027 counts in 2027)", () => {
    const rows: PeriodEarningsRow[] = [
      {
        periodKey: "2026-26",
        label: "2026 — Pay Period 26",
        periodEndYear: 2026,
        payDate: "2026-12-24",
        payDateYear: 2026,
        grossPay: 2600,
        effectiveNet: 2000,
        totalHrs: 80,
        regHrs: 80,
        otHrs: 0,
        sickHrs: 0,
        compEarnedHrs: 0,
        compUsedHrs: 0,
        vacHrs: 0,
        dhHrs: 0,
      },
      {
        periodKey: "2026-27",
        label: "2026 — Pay Period 27",
        periodEndYear: 2026,
        payDate: "2027-01-07",
        payDateYear: 2027,
        grossPay: 2800,
        effectiveNet: 2150,
        totalHrs: 84,
        regHrs: 80,
        otHrs: 4,
        sickHrs: 0,
        compEarnedHrs: 0,
        compUsedHrs: 0,
        vacHrs: 0,
        dhHrs: 0,
      },
    ];

    const y2026 = groupEarningsByPayDateYear(rows, 2026);
    const y2027 = groupEarningsByPayDateYear(rows, 2027);

    expect(y2026.periods.map((p) => p.periodKey)).toEqual(["2026-26"]);
    expect(y2026.totals.grossPay).toBe(2600);

    expect(y2027.periods.map((p) => p.periodKey)).toEqual(["2026-27"]);
    expect(y2027.totals.grossPay).toBe(2800);
    expect(y2027.totals.otHrs).toBe(4);
  });

  it("supports year-based DH allowance (8.0 hrs 2026, 16.0 hrs 2027+)", () => {
    const json = '{"2026":8,"2027":16}';
    expect(getDhAllowanceForYear(json, 2026)).toBe(8);
    expect(getDhAllowanceForYear(json, 2027)).toBe(16);
    expect(getDhAllowanceForYear(json, 2028)).toBe(16);
  });

  it("respects paystub actual net override while preserving gross and est net", () => {
    const res = calcPeriodPay(
      [
        {
          regHrs: 80,
          otHrs: 2,
          sickHrs: 0,
          compEarnedHrs: 1,
          compUsedHrs: 0,
          vacHrs: 0,
          dhHrs: 0,
          otherHrs: 0,
        },
      ],
      30,
      1.5,
      0.2,
      1950
    );

    expect(res.grossPay).toBe(2490);
    expect(res.estNet).toBe(1992);
    expect(res.effectiveNet).toBe(1950);
    expect(res.actualNetOverride).toBe(1950);
  });
});
