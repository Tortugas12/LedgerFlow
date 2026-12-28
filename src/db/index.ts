import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import fs from "fs";
import path from "path";
import * as schema from "./schema";

let sqliteInstance: Database.Database | null = null;
let dbInstance: ReturnType<typeof drizzle<typeof schema>> | null = null;

export function getDatabasePath(): string {
  const configured = process.env.DATABASE_PATH;
  if (configured && configured.trim().length > 0) {
    return configured.trim();
  }
  return path.join(process.cwd(), "data", "ledgerflow.db");
}

export function initSchema(sqlite: Database.Database): void {
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      is_household_member INTEGER NOT NULL DEFAULT 1,
      theme TEXT NOT NULL DEFAULT 'financial',
      theme_mode TEXT NOT NULL DEFAULT 'dark',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS user_settings (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      seed_payday TEXT NOT NULL DEFAULT '2026-01-08',
      pay_frequency TEXT NOT NULL DEFAULT 'biweekly',
      period_end_day_of_week INTEGER NOT NULL DEFAULT 6,
      payday_lag_days INTEGER NOT NULL DEFAULT 5,
      hourly_rate REAL NOT NULL DEFAULT 32.5,
      ot_multiplier REAL NOT NULL DEFAULT 1.5,
      estimated_tax_rate REAL NOT NULL DEFAULT 0.24,
      dh_allowance_by_year_json TEXT NOT NULL DEFAULT '{"2026":8,"2027":16,"2028":16}',
      starting_vacation_hrs REAL NOT NULL DEFAULT 80,
      starting_sick_hrs REAL NOT NULL DEFAULT 64,
      starting_comp_hrs REAL NOT NULL DEFAULT 16,
      vacation_accrual_per_period REAL NOT NULL DEFAULT 4.62,
      sick_accrual_per_period REAL NOT NULL DEFAULT 3.69,
      cash_buffer REAL NOT NULL DEFAULT 1000,
      payoff_strategy TEXT NOT NULL DEFAULT 'snowball',
      monthly_budget REAL NOT NULL DEFAULT 3200,
      share_in_household INTEGER NOT NULL DEFAULT 1,
      simplefin_token_enc TEXT,
      simplefin_last_sync_at TEXT,
      simplefin_status TEXT NOT NULL DEFAULT 'disconnected',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS timesheet_periods (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      period_key TEXT NOT NULL,
      period_end_year INTEGER NOT NULL,
      period_number INTEGER NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      pay_date TEXT NOT NULL,
      pay_date_year INTEGER NOT NULL,
      actual_net_override REAL,
      note TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_timesheet_periods_user_key
      ON timesheet_periods(user_id, period_key);

    CREATE TABLE IF NOT EXISTS timesheet_days (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      period_key TEXT NOT NULL,
      work_date TEXT NOT NULL,
      reg_hrs REAL NOT NULL DEFAULT 0,
      ot_hrs REAL NOT NULL DEFAULT 0,
      sick_hrs REAL NOT NULL DEFAULT 0,
      comp_earned_hrs REAL NOT NULL DEFAULT 0,
      comp_used_hrs REAL NOT NULL DEFAULT 0,
      vac_hrs REAL NOT NULL DEFAULT 0,
      dh_hrs REAL NOT NULL DEFAULT 0,
      other_hrs REAL NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_timesheet_days_user_date
      ON timesheet_days(user_id, work_date);

    CREATE TABLE IF NOT EXISTS bank_accounts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      account_type TEXT NOT NULL DEFAULT 'checking',
      institution TEXT NOT NULL DEFAULT '',
      balance REAL NOT NULL DEFAULT 0,
      external_id TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS balance_snapshots (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      snapshot_date TEXT NOT NULL,
      checking_total REAL NOT NULL DEFAULT 0,
      savings_total REAL NOT NULL DEFAULT 0,
      debt_total REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS debts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'credit_card',
      original_balance REAL NOT NULL,
      current_balance REAL NOT NULL,
      min_payment REAL NOT NULL DEFAULT 0,
      apr REAL NOT NULL DEFAULT 0,
      due_day INTEGER NOT NULL DEFAULT 15,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS debt_payments (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      debt_id TEXT NOT NULL REFERENCES debts(id) ON DELETE CASCADE,
      payment_date TEXT NOT NULL,
      amount REAL NOT NULL,
      balance_after REAL NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS recurring_bills (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Utilities',
      amount REAL NOT NULL,
      due_day INTEGER NOT NULL DEFAULT 1,
      frequency TEXT NOT NULL DEFAULT 'monthly',
      is_paid_current_period INTEGER NOT NULL DEFAULT 0,
      auto_pay INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      tx_date TEXT NOT NULL,
      merchant TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Uncategorized',
      amount REAL NOT NULL,
      account_name TEXT NOT NULL DEFAULT 'Checking',
      source TEXT NOT NULL DEFAULT 'manual',
      external_id TEXT,
      created_at TEXT NOT NULL
    );
  `);
}

export function getSqlite(): Database.Database {
  if (!sqliteInstance) {
    const dbPath = getDatabasePath();
    if (dbPath !== ":memory:") {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    sqliteInstance = new Database(dbPath);
    initSchema(sqliteInstance);
  }
  return sqliteInstance;
}

export function getDb() {
  if (!dbInstance) {
    dbInstance = drizzle(getSqlite(), { schema });
  }
  return dbInstance;
}

export function createInMemoryDb() {
  const sqlite = new Database(":memory:");
  initSchema(sqlite);
  return { sqlite, db: drizzle(sqlite, { schema }) };
}
