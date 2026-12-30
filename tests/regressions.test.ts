import fs from "fs";
import path from "path";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { initSchema } from "@/db";
import { isBillPaidNow } from "@/lib/bills";
import { thinSnapshots } from "@/lib/balances";
import { isRealIsoDate } from "@/lib/dates";
import { detectRecurringCharges, inferCategory, parseCsv } from "@/lib/imports";
import { generatePayPeriods } from "@/lib/pay-schedule";
import { projectPayoff } from "@/lib/snowball";

describe("upgrading a 1.0.1 database", () => {
  it("keeps the data, adds what is new, and can run twice", () => {
    const db = new Database(":memory:");
    db.exec(fs.readFileSync(path.join(__dirname, "fixtures/schema-v1.0.1.sql"), "utf8"));
    db.exec(`
      INSERT INTO users (id, username, display_name, password_hash, created_at, updated_at)
        VALUES ('u', 'alice', 'Alice', 'x', '2026-01-01', '2026-01-01');
      INSERT INTO recurring_bills (id, user_id, name, category, amount, is_paid_current_period, updated_at) VALUES
        ('b1', 'u', 'Rent', 'Housing', 900, 1, '2026-12-03T10:00:00.000Z'),
        ('b2', 'u', 'Water', 'Utilities', 40, 0, '2026-12-04T10:00:00.000Z');`);
    initSchema(db);
    initSchema(db);
    expect(db.prepare("SELECT id, amount, paid_on FROM recurring_bills ORDER BY id").all()).toEqual([
      { id: "b1", amount: 900, paid_on: "2026-12-03" },
      { id: "b2", amount: 40, paid_on: null },
    ]);
    expect(db.prepare("SELECT count(*) AS n FROM sessions").get()).toEqual({ n: 0 });
    // Two rows may share a period number after a schedule change; the old unique index forbade it.
    expect(
      db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'idx_timesheet_periods_user_key'").get()
    ).toBeUndefined();
  });
});

describe("imports", () => {
  it("reads a bank file where purchases are negative", () => {
    const r = parseCsv(
      "Date,Description,Amount\n12/01/2026,KROGER,-20.00\n12/02/26,SHELL OIL,-30\n12/03/2026,PAYROLL,2000"
    );
    expect(r.flippedSigns).toBe(true);
    expect(r.items.map((t) => [t.txDate, t.amount])).toEqual([
      ["2026-12-01", 20],
      ["2026-12-02", 30],
      ["2026-12-03", -2000],
    ]);
  });

  it("lets the user overrule the guess", () => {
    const refundsOnly = "Date,Description,Amount\n2026-12-01,Refund,-20\n2026-12-02,Refund,-5";
    expect(parseCsv(refundsOnly, "positive").items.map((t) => t.amount)).toEqual([-20, -5]);
  });

  it("handles separate debit and credit columns, brackets, a BOM and line breaks inside quotes", () => {
    const r = parseCsv('\uFEFFDate,Description,Debit,Credit\n2026-12-01,"Corner\nShop",12.50,\n2026-12-02,Refund,,4');
    expect(r.items.map((t) => t.amount)).toEqual([12.5, -4]);
    expect(parseCsv("Date,Merchant,Amount\n2026-12-01,A,(5.00)\n2026-12-02,B,7\n2026-12-03,C,8").items[0].amount).toBe(
      -5
    );
  });

  it("counts rows it cannot read", () => {
    const r = parseCsv("Date,Merchant,Amount\n2026-02-31,Impossible,5\n2026-02-01,Fine,5\n2026-02-02,Bad,abc");
    expect([r.items.length, r.skippedRows]).toEqual([1, 2]);
  });

  it("matches whole words when guessing a category", () => {
    expect(inferCategory("Las Vegas Hotel")).toBe("Uncategorized");
    expect(inferCategory("Shell Oil 1234")).toBe("Auto & Fuel");
  });

  it("does not call frequent shopping a recurring charge", () => {
    const visits = ["01", "03", "04", "09", "17"].map((d) => ({
      merchant: "Corner Cafe",
      amount: 9,
      txDate: `2026-03-${d}`,
      category: "Dining",
    }));
    expect(detectRecurringCharges(visits)).toEqual([]);
  });
});

describe("dates, bills and projections", () => {
  it("rejects dates that do not exist", () => {
    expect(["2026-02-28", "2028-02-29", "2026-02-29", "2026-13-01", "nope"].map(isRealIsoDate)).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
  });

  it("makes a paid bill due again in its next cycle", () => {
    expect(isBillPaidNow("monthly", "2026-11-30", "2026-12-01")).toBe(false);
    expect(isBillPaidNow("monthly", "2026-12-01", "2026-12-31")).toBe(true);
    expect(isBillPaidNow("biweekly", "2026-12-01", "2026-12-14")).toBe(true);
    expect(isBillPaidNow("biweekly", "2026-12-01", "2026-12-15")).toBe(false);
    expect(isBillPaidNow("annual", "2026-01-05", "2026-12-31")).toBe(true);
  });

  it("builds weekly periods from an anchor many years back", () => {
    const config = {
      seedPayday: "2008-01-10",
      payFrequency: "weekly",
      periodEndDayOfWeek: 6,
      paydayLagDays: 5,
    } as const;
    expect(generatePayPeriods(config, 2026, 2026).length).toBeGreaterThanOrEqual(52);
  });

  it("says when payments never clear a debt", () => {
    const debt = {
      id: "d",
      name: "Card",
      originalBalance: 50_000,
      currentBalance: 50_000,
      dueDay: 1,
      minPayment: 10,
      apr: 29,
    };
    expect(projectPayoff([debt], 0, "snowball", "2026-01-01").paidOff).toBe(false);
    expect(projectPayoff([debt], 5_000, "snowball", "2026-01-01").paidOff).toBe(true);
  });

  it("thins old graph points to one a week but keeps the first and the last year", () => {
    const points = Array.from({ length: 800 }, (_, i) => ({
      snapshotDate: new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10),
      checkingTotal: i,
      savingsTotal: 0,
      debtTotal: 0,
    }));
    const today = points[799].snapshotDate;
    const thinned = thinSnapshots(points, today);
    expect(thinned[0]).toBe(points[0]);
    expect(thinned[thinned.length - 1]).toBe(points[799]);
    expect(thinned.length).toBeLessThan(440);
  });
});
