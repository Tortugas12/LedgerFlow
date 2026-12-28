import { describe, it, expect } from "vitest";
import { calculateSnowballPlan, projectPayoff, type DebtInput } from "@/lib/snowball";

const SAMPLE_DEBTS: DebtInput[] = [
  {
    id: "d_small",
    name: "Medical",
    originalBalance: 1000,
    currentBalance: 400,
    minPayment: 50,
    apr: 0,
    dueDay: 10,
  },
  {
    id: "d_high_apr",
    name: "Credit Card",
    originalBalance: 3000,
    currentBalance: 2000,
    minPayment: 60,
    apr: 24,
    dueDay: 15,
  },
  {
    id: "d_auto",
    name: "Auto Loan",
    originalBalance: 10000,
    currentBalance: 7000,
    minPayment: 250,
    apr: 5,
    dueDay: 20,
  },
];

describe("snowball waterfall & projection", () => {
  it("targets smallest balance first in Snowball and cascades leftover extra pool", () => {
    // Total mins = 50 + 60 + 250 = 360. Cash = 2000, Buffer = 1000 -> extraPool = 640
    const plan = calculateSnowballPlan(SAMPLE_DEBTS, 2000, 1000, "snowball");

    expect(plan.totalMinPayments).toBe(360);
    expect(plan.extraPool).toBe(640);

    // First row is Medical ($400 balance). Needs $350 extra after $50 min -> paid off!
    expect(plan.rows[0].debtId).toBe("d_small");
    expect(plan.rows[0].suggestedPayment).toBe(400);
    expect(plan.rows[0].remainingAfterSuggested).toBe(0);
    expect(plan.rows[0].status).toBe("paid_off");

    // Leftover extra = 640 - 350 = 290 cascades to Credit Card ($60 min + $290 = $350)
    expect(plan.rows[1].debtId).toBe("d_high_apr");
    expect(plan.rows[1].suggestedPayment).toBe(350);
    expect(plan.rows[1].status).toBe("target");

    // Auto loan gets minimum
    expect(plan.rows[2].debtId).toBe("d_auto");
    expect(plan.rows[2].suggestedPayment).toBe(250);
    expect(plan.rows[2].status).toBe("minimum");
  });

  it("targets highest APR first in Avalanche", () => {
    const plan = calculateSnowballPlan(SAMPLE_DEBTS, 1600, 1000, "avalanche");
    expect(plan.rows[0].debtId).toBe("d_high_apr");
    expect(plan.rows[0].extraApplied).toBe(240); // 1600 - 1000 - 360
    expect(plan.rows[0].status).toBe("target");
  });

  it("projects faster payoff date and less interest with extra monthly payment", () => {
    const base = projectPayoff(SAMPLE_DEBTS, 0, "snowball", "2026-12-28");
    const boosted = projectPayoff(SAMPLE_DEBTS, 400, "snowball", "2026-12-28");

    expect(boosted.monthsToPayoff).toBeLessThan(base.monthsToPayoff);
    expect(boosted.totalInterestPaid).toBeLessThan(base.totalInterestPaid);
    expect(boosted.curve[boosted.curve.length - 1].remainingBalance).toBe(0);
  });
});
