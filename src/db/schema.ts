import { sqliteTable, text, integer, real, index, uniqueIndex } from "drizzle-orm/sqlite-core";

export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  username: text("username").notNull().unique(),
  displayName: text("display_name").notNull(),
  passwordHash: text("password_hash").notNull(),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  isHouseholdMember: integer("is_household_member", { mode: "boolean" }).notNull().default(true),
  theme: text("theme").notNull().default("financial"),
  themeMode: text("theme_mode").notNull().default("dark"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  lastLoginAt: text("last_login_at"),
});

// Server-side session list, so sign-out and password resets really end access.
export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  userId: text("user_id").references(() => users.id, { onDelete: "cascade" }), // null for the blind Admin
  scope: text("scope").notNull(), // user | admin
  createdAt: text("created_at").notNull(),
  expiresAt: text("expires_at").notNull(),
});

export const userSettings = sqliteTable("user_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  // Pay Schedule
  seedPayday: text("seed_payday").notNull().default("2026-01-08"),
  payFrequency: text("pay_frequency").notNull().default("biweekly"), // weekly | biweekly | semimonthly | monthly
  periodEndDayOfWeek: integer("period_end_day_of_week").notNull().default(6), // 0=Sun..6=Sat
  paydayLagDays: integer("payday_lag_days").notNull().default(5),
  // Rates & Accruals
  hourlyRate: real("hourly_rate").notNull().default(32.5),
  otMultiplier: real("ot_multiplier").notNull().default(1.5),
  estimatedTaxRate: real("estimated_tax_rate").notNull().default(0.24),
  dhAllowanceByYearJson: text("dh_allowance_by_year_json").notNull().default('{"2026":8,"2027":16,"2028":16}'),
  startingVacationHrs: real("starting_vacation_hrs").notNull().default(80),
  startingSickHrs: real("starting_sick_hrs").notNull().default(64),
  startingCompHrs: real("starting_comp_hrs").notNull().default(16),
  vacationAccrualPerPeriod: real("vacation_accrual_per_period").notNull().default(4.62),
  sickAccrualPerPeriod: real("sick_accrual_per_period").notNull().default(3.69),
  // Household & Strategy
  cashBuffer: real("cash_buffer").notNull().default(1000),
  payoffStrategy: text("payoff_strategy").notNull().default("snowball"), // snowball | avalanche
  monthlyBudget: real("monthly_budget").notNull().default(3200),
  shareInHousehold: integer("share_in_household", { mode: "boolean" }).notNull().default(true),
  // SimpleFIN encrypted at rest (AES-256-GCM)
  simplefinTokenEnc: text("simplefin_token_enc"),
  simplefinLastSyncAt: text("simplefin_last_sync_at"),
  simplefinStatus: text("simplefin_status").notNull().default("disconnected"),
  updatedAt: text("updated_at").notNull(),
});

export const timesheetPeriods = sqliteTable(
  "timesheet_periods",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    periodKey: text("period_key").notNull(), // e.g., 2026-27
    periodEndYear: integer("period_end_year").notNull(),
    periodNumber: integer("period_number").notNull(),
    startDate: text("start_date").notNull(), // YYYY-MM-DD
    endDate: text("end_date").notNull(), // YYYY-MM-DD
    payDate: text("pay_date").notNull(), // YYYY-MM-DD
    payDateYear: integer("pay_date_year").notNull(),
    actualNetOverride: real("actual_net_override"),
    note: text("note").notNull().default(""),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => ({
    // Keyed by dates, not period number: numbers move when the pay schedule changes.
    userPeriodDates: index("idx_timesheet_periods_user_dates").on(t.userId, t.startDate, t.endDate),
  })
);

export const timesheetDays = sqliteTable(
  "timesheet_days",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    periodKey: text("period_key").notNull(),
    workDate: text("work_date").notNull(), // YYYY-MM-DD
    regHrs: real("reg_hrs").notNull().default(0),
    otHrs: real("ot_hrs").notNull().default(0),
    sickHrs: real("sick_hrs").notNull().default(0),
    compEarnedHrs: real("comp_earned_hrs").notNull().default(0),
    compUsedHrs: real("comp_used_hrs").notNull().default(0),
    vacHrs: real("vac_hrs").notNull().default(0),
    dhHrs: real("dh_hrs").notNull().default(0),
    otherHrs: real("other_hrs").notNull().default(0),
    note: text("note").notNull().default(""),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => ({
    userDateUnique: uniqueIndex("idx_timesheet_days_user_date").on(t.userId, t.workDate),
  })
);

export const bankAccounts = sqliteTable("bank_accounts", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  accountType: text("account_type").notNull().default("checking"), // checking | savings | hysa | cash | credit
  institution: text("institution").notNull().default(""),
  balance: real("balance").notNull().default(0),
  externalId: text("external_id"),
  updatedAt: text("updated_at").notNull(),
});

export const balanceSnapshots = sqliteTable("balance_snapshots", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  snapshotDate: text("snapshot_date").notNull(), // YYYY-MM-DD
  checkingTotal: real("checking_total").notNull().default(0),
  savingsTotal: real("savings_total").notNull().default(0),
  debtTotal: real("debt_total").notNull().default(0),
  createdAt: text("created_at").notNull(),
});

export const debts = sqliteTable("debts", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  category: text("category").notNull().default("credit_card"), // credit_card | auto | student | medical | mortgage | personal
  originalBalance: real("original_balance").notNull(),
  currentBalance: real("current_balance").notNull(),
  minPayment: real("min_payment").notNull().default(0),
  apr: real("apr").notNull().default(0),
  dueDay: integer("due_day").notNull().default(15),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const debtPayments = sqliteTable("debt_payments", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  debtId: text("debt_id")
    .notNull()
    .references(() => debts.id, { onDelete: "cascade" }),
  paymentDate: text("payment_date").notNull(), // YYYY-MM-DD
  amount: real("amount").notNull(),
  balanceAfter: real("balance_after").notNull(),
  note: text("note").notNull().default(""),
  createdAt: text("created_at").notNull(),
});

export const recurringBills = sqliteTable("recurring_bills", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  category: text("category").notNull().default("Utilities"),
  amount: real("amount").notNull(),
  dueDay: integer("due_day").notNull().default(1),
  frequency: text("frequency").notNull().default("monthly"), // monthly | biweekly | annual
  isPaidCurrentPeriod: integer("is_paid_current_period", { mode: "boolean" }).notNull().default(false),
  paidOn: text("paid_on"), // YYYY-MM-DD of the last payment; "paid" expires with the billing cycle
  autoPay: integer("auto_pay", { mode: "boolean" }).notNull().default(false),
  updatedAt: text("updated_at").notNull(),
});

export const transactions = sqliteTable("transactions", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  txDate: text("tx_date").notNull(), // YYYY-MM-DD
  merchant: text("merchant").notNull(),
  description: text("description").notNull().default(""),
  category: text("category").notNull().default("Uncategorized"),
  amount: real("amount").notNull(), // positive = outflow/spend, negative = inflow/income
  accountName: text("account_name").notNull().default("Checking"),
  source: text("source").notNull().default("manual"), // manual | csv | ofx | simplefin
  externalId: text("external_id"),
  createdAt: text("created_at").notNull(),
});
