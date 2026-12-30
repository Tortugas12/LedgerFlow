// Five years of heavy use: 25k transactions, 1.3k timesheet days, 40 debts, 60 bills, 1.8k snapshots.
import fs from "node:fs";
import Database from "better-sqlite3";
import { startServer, setup, recorder, addDays, isoToday, Client, PW } from "./lib.mjs";

const { check, finish } = recorder("perf");
const s = await startServer(3304);
try {
  const a = await setup(s.base, "heavy");
  const today = isoToday();
  const db = new Database(s.dbPath);
  db.pragma("busy_timeout = 5000");
  const row = (table, o) => db.prepare(`INSERT INTO ${table} (${Object.keys(o)}) VALUES (${Object.keys(o).map(() => "?")})`).run(...Object.values(o));
  db.transaction(() => {
    const cats = ["Groceries", "Dining", "Shopping", "Utilities", "Housing"];
    for (let i = 0; i < 25000; i += 1) row("transactions", { id: `t${i}`, user_id: a.id, tx_date: addDays(today, -(i % 1825)), merchant: `Merchant ${i % 400}`, description: "Purchase", category: cats[i % 5], amount: (i % 90) + 1.25, account_name: "Main", source: "csv", created_at: "x" });
    for (let i = 0; i < 1300; i += 1) row("timesheet_days", { id: `d${i}`, user_id: a.id, period_key: `k${Math.floor(i / 10)}`, work_date: addDays(today, -i), reg_hrs: 8, updated_at: "x" });
    for (let i = 0; i < 40; i += 1) row("debts", { id: `b${i}`, user_id: a.id, name: `Debt ${i}`, original_balance: 9000, current_balance: 1000 + i * 100, min_payment: 50, apr: 12, created_at: "x", updated_at: "x" });
    for (let i = 0; i < 60; i += 1) row("recurring_bills", { id: `r${i}`, user_id: a.id, name: `Bill ${i}`, amount: 20, updated_at: today });
    for (let i = 0; i < 1800; i += 1) row("balance_snapshots", { id: `s${i}`, user_id: a.id, snapshot_date: addDays(today, -i), checking_total: 100, savings_total: 100, debt_total: 1000 + i, created_at: "x" });
  })();
  db.close();
  const urls = ["/api/home/household", "/api/home/timesheet-summary", "/api/timesheet", "/api/timesheet?view=monthly", "/api/timesheet?view=yearly", "/api/financial/summary", "/api/financial/transactions?scope=month", "/api/financial/transactions?scope=year", "/api/financial/transactions?scope=all", "/api/financial/transactions?scope=all&q=merchant%2012", "/api/financial/recurring", "/api/settings"];
  const p95 = (v) => [...v].sort((x, y) => x - y)[Math.floor(v.length * 0.95)];
  const table = [];
  for (const u of urls) {
    await a.get(u);
    const ms = [];
    let bytes = 0;
    for (let i = 0; i < 20; i += 1) { const r = await a.get(u); ms.push(r.ms); bytes = r.bytes; }
    const load = (await Promise.all(Array.from({ length: 10 }, async () => { const v = []; for (let i = 0; i < 3; i += 1) v.push((await a.get(u)).ms); return v; }))).flat();
    table.push({ url: u, p95_1user: Math.round(p95(ms)), p95_10users: Math.round(p95(load)), KB: Math.round(bytes / 1024) });
  }
  console.table(table);
  check("PERF-1", "95th percentile under 200 ms, one user", table.every((r) => r.p95_1user < 200), table.filter((r) => r.p95_1user >= 200).map((r) => `${r.url} ${r.p95_1user}ms`));
  check("PERF-2", "95th percentile under 500 ms, ten users", table.every((r) => r.p95_10users < 500), table.filter((r) => r.p95_10users >= 500).map((r) => `${r.url} ${r.p95_10users}ms`));
  check("PERF-3", "every response under 500 KB", table.every((r) => r.KB < 500), table.filter((r) => r.KB >= 500).map((r) => `${r.url} ${r.KB}KB`));

  // Does a burst of sign-ins stall everyone else?
  const logins = Array.from({ length: 8 }, () => new Client(s.base).post("/api/auth/login", { username: "heavy", password: PW }));
  await new Promise((r) => setTimeout(r, 15));
  const during = await a.get("/api/health");
  await Promise.all(logins);
  check("PERF-4", "other requests stay under 200 ms during 8 simultaneous sign-ins", during.ms < 200, `${Math.round(during.ms)}ms`);

  // Sustained mixed load: memory must level off.
  const rss = () => Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${s.pid}/status`, "utf8"))[1]) / 1024;
  const samples = [];
  const end = Date.now() + 24000;
  let n = 0;
  let errors = 0;
  let next = Date.now();
  while (Date.now() < end) {
    const rs = await Promise.all([a.get(urls[n % urls.length]), a.get(urls[(n + 3) % urls.length]), a.post("/api/financial/transactions", { txDate: today, merchant: "load", amount: 1 }), a.patch("/api/settings", { cashBuffer: n % 1000 })]);
    errors += rs.filter((r) => r.status >= 400).length;
    n += 1;
    if (Date.now() > next) { samples.push(Math.round(rss())); next += 2000; }
  }
  const half = Math.floor(samples.length / 2);
  const avg = (v) => v.reduce((x, y) => x + y, 0) / v.length;
  console.log(`mixed load: ${n * 4} requests, ${errors} errors, memory MB: ${samples.join(" ")}`);
  check("LOAD-1", "no errors with reads and writes mixed", errors === 0, errors);
  check("LOAD-2", "memory growth levels off", avg(samples.slice(half)) < avg(samples.slice(1, half)) * 1.35, samples.join(" "));
} finally {
  s.stop();
}
finish();
