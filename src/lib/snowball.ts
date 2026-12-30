export interface DebtInput {
  id: string;
  name: string;
  originalBalance: number;
  currentBalance: number;
  minPayment: number;
  apr: number;
  dueDay: number;
  category?: string;
}

export interface SnowballRow {
  debtId: string;
  name: string;
  total: number;
  minPayment: number;
  suggestedPayment: number;
  extraApplied: number;
  remainingAfterSuggested: number;
  status: "target" | "minimum" | "paid_off";
}

export interface SnowballPlan {
  strategy: "snowball" | "avalanche";
  cashAvailable: number;
  buffer: number;
  totalMinPayments: number;
  extraPool: number;
  rows: SnowballRow[];
}

export function sortDebtsByStrategy(debts: DebtInput[], strategy: "snowball" | "avalanche"): DebtInput[] {
  return [...debts].sort((a, b) => {
    if (strategy === "avalanche") {
      if (b.apr !== a.apr) return b.apr - a.apr;
      return a.currentBalance - b.currentBalance;
    }
    if (a.currentBalance !== b.currentBalance) return a.currentBalance - b.currentBalance;
    return b.apr - a.apr;
  });
}

/**
 * Computes the next-paycheck Snowball or Avalanche waterfall distribution.
 */
export function calculateSnowballPlan(
  debts: DebtInput[],
  cashAvailable: number,
  buffer: number,
  strategy: "snowball" | "avalanche" = "snowball",
  extraOverride?: number
): SnowballPlan {
  const active = sortDebtsByStrategy(
    debts.filter((d) => d.currentBalance > 0.005),
    strategy
  );
  const totalMinPayments = Number(
    active.reduce((sum, d) => sum + Math.min(d.minPayment, d.currentBalance), 0).toFixed(2)
  );
  const computedPool = Math.max(0, cashAvailable - buffer - totalMinPayments);
  const extraPool = Number((extraOverride !== undefined ? Math.max(0, extraOverride) : computedPool).toFixed(2));

  let remainingExtra = extraPool;
  const rows: SnowballRow[] = active.map((d) => {
    const baseMin = Math.min(d.minPayment, d.currentBalance);
    const roomAfterMin = Math.max(0, d.currentBalance - baseMin);
    const extraApplied = remainingExtra > 0 ? Number(Math.min(remainingExtra, roomAfterMin).toFixed(2)) : 0;
    remainingExtra = Number(Math.max(0, remainingExtra - extraApplied).toFixed(2));
    const suggestedPayment = Number((baseMin + extraApplied).toFixed(2));
    const remainingAfterSuggested = Number(Math.max(0, d.currentBalance - suggestedPayment).toFixed(2));
    const status: SnowballRow["status"] =
      remainingAfterSuggested <= 0.005 ? "paid_off" : extraApplied > 0 ? "target" : "minimum";
    return {
      debtId: d.id,
      name: d.name,
      total: Number(d.currentBalance.toFixed(2)),
      minPayment: Number(baseMin.toFixed(2)),
      suggestedPayment,
      extraApplied,
      remainingAfterSuggested,
      status,
    };
  });

  return {
    strategy,
    cashAvailable: Number(cashAvailable.toFixed(2)),
    buffer: Number(buffer.toFixed(2)),
    totalMinPayments,
    extraPool,
    rows,
  };
}

export interface PayoffCurvePoint {
  month: number;
  label: string;
  remainingBalance: number;
  interestPaidCumulative: number;
}

export interface PayoffProjection {
  /** False when payments never clear the debt within 30 years; debtFreeDate is then meaningless. */
  paidOff: boolean;
  monthsToPayoff: number;
  debtFreeDate: string; // YYYY-MM-DD
  totalInterestPaid: number;
  curve: PayoffCurvePoint[];
}

/**
 * Projects month-by-month debt payoff using Snowball/Avalanche rollover math.
 */
export function projectPayoff(
  debts: DebtInput[],
  monthlyExtraPayment: number,
  strategy: "snowball" | "avalanche" = "snowball",
  startDateIso = "2026-12-28"
): PayoffProjection {
  const balances = sortDebtsByStrategy(
    debts.filter((d) => d.currentBalance > 0.005),
    strategy
  ).map((d) => ({
    ...d,
    bal: d.currentBalance,
  }));

  const [sy, sm] = startDateIso.split("-").map(Number);
  const startYear = sy || 2026;
  const startMonth = (sm || 1) - 1;

  const totalStart = balances.reduce((s, d) => s + d.bal, 0);
  if (totalStart <= 0.005) {
    return {
      paidOff: true,
      monthsToPayoff: 0,
      debtFreeDate: startDateIso,
      totalInterestPaid: 0,
      curve: [{ month: 0, label: "Now", remainingBalance: 0, interestPaidCumulative: 0 }],
    };
  }

  const fixedMonthlyBudget = balances.reduce((s, d) => s + d.minPayment, 0) + Math.max(0, monthlyExtraPayment);

  const curve: PayoffCurvePoint[] = [
    {
      month: 0,
      label: "Now",
      remainingBalance: Number(totalStart.toFixed(2)),
      interestPaidCumulative: 0,
    },
  ];

  let month = 0;
  let totalInterest = 0;
  const maxMonths = 360;

  while (month < maxMonths) {
    const remainingSum = balances.reduce((s, d) => s + d.bal, 0);
    if (remainingSum <= 0.01) break;
    month += 1;

    // 1. Accrue monthly interest
    for (const d of balances) {
      if (d.bal > 0) {
        const interest = d.bal * (Math.max(0, d.apr) / 100 / 12);
        d.bal += interest;
        totalInterest += interest;
      }
    }

    // 2. Pay minimums from the fixed monthly snowball budget
    let pool = fixedMonthlyBudget;
    for (const d of balances) {
      if (d.bal > 0 && pool > 0) {
        const minPay = Math.min(d.minPayment, d.bal, pool);
        d.bal -= minPay;
        pool -= minPay;
      }
    }

    // 3. Apply all remaining pool (extra + rolled-over minimums) in strategy order
    for (const d of balances) {
      if (d.bal > 0 && pool > 0) {
        const extra = Math.min(d.bal, pool);
        d.bal -= extra;
        pool -= extra;
      }
    }

    const newSum = Math.max(
      0,
      balances.reduce((s, d) => s + d.bal, 0)
    );
    const dt = new Date(Date.UTC(startYear, startMonth + month, 1));
    const label = dt.toLocaleDateString("en-US", {
      month: "short",
      year: "2-digit",
      timeZone: "UTC",
    });

    // Record every month for <=36m, otherwise every 2nd or 3rd month plus final point
    const step = month <= 36 ? 1 : 2;
    if (month % step === 0 || newSum <= 0.01) {
      curve.push({
        month,
        label,
        remainingBalance: Number(newSum.toFixed(2)),
        interestPaidCumulative: Number(totalInterest.toFixed(2)),
      });
    }
    if (newSum <= 0.01) break;
  }

  const endDt = new Date(Date.UTC(startYear, startMonth + month, 1));
  const debtFreeDate = `${endDt.getUTCFullYear()}-${String(endDt.getUTCMonth() + 1).padStart(2, "0")}-01`;

  return {
    paidOff: balances.reduce((s, d) => s + d.bal, 0) <= 0.01,
    monthsToPayoff: month,
    debtFreeDate,
    totalInterestPaid: Number(totalInterest.toFixed(2)),
    curve,
  };
}
