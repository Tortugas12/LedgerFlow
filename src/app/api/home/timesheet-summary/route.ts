import { NextResponse } from "next/server";
import { calcPeriodPay, findCurrentPayPeriod } from "@/lib/pay-schedule";
import { userRoute } from "@/lib/route";
import { loadTimesheet } from "@/lib/timesheet";
import { todayIsoDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export const GET = userRoute((_req, user) => {
  const today = todayIsoDate();
  const year = Number(today.slice(0, 4));
  const sheet = loadTimesheet(user.id, year - 1, year + 1);
  const current = findCurrentPayPeriod(sheet.periods, today);
  if (!current) return NextResponse.json({ currentPeriod: null });

  const { hourlyRate, otMultiplier, estimatedTaxRate } = sheet.settings;
  return NextResponse.json({
    currentPeriod: {
      periodKey: current.periodKey,
      label: current.label,
      startDate: current.startDate,
      endDate: current.endDate,
      payDate: current.payDate,
      ...calcPeriodPay(
        sheet.daysFor(current),
        hourlyRate,
        otMultiplier,
        estimatedTaxRate,
        sheet.metaFor(current)?.actualNetOverride
      ),
    },
    balances: sheet.balancesFor(year),
  });
});
