import Database from "better-sqlite3";
import { startServer, setup, admin, addUser, recorder, mockSimpleFin, isoToday, addDays } from "./lib.mjs";

const { check, finish } = recorder("data");
const s = await startServer(3303);
const mock = await mockSimpleFin(3390);
const today = isoToday();
const month = today.slice(0, 7);
const year = Number(today.slice(0, 4));
const near = (a, b, e = 0.011) => Math.abs(a - b) <= e;
try {
  const a = await setup(s.base, "alice");
  const adm = await admin(s.base);
  const txs = async (c = a, q = "scope=all") => (await c.get(`/api/financial/transactions?${q}`)).json;
  const imp = (content, extra = {}, c = a) => c.post("/api/financial/import", { format: "csv", content, ...extra });

  // --- validation ---
  const badJson = [];
  for (const [m, u] of [["POST", "/api/financial/transactions"], ["POST", "/api/financial/bills"], ["POST", "/api/financial/debts"], ["POST", "/api/financial/import"], ["PATCH", "/api/settings"], ["PATCH", "/api/timesheet"], ["POST", "/api/auth/login"]]) {
    const r = await a.req(m, u, "{bad");
    if (r.status !== 400) badJson.push(`${u}=${r.status}`);
  }
  check("VAL-1", "malformed JSON gives 400", badJson.length === 0, badJson);
  check("VAL-2", "impossible transaction date refused", (await a.post("/api/financial/transactions", { txDate: "2026-02-31", merchant: "x", amount: 1 })).status === 400);
  check("VAL-3", "impossible seed payday refused", (await a.patch("/api/settings", { seedPayday: "2026-99-99" })).status === 400);
  await a.patch("/api/settings", { seedPayday: "2026-01-08" });
  check("VAL-4", "impossible work date refused", (await a.patch("/api/timesheet", { action: "save_day", periodKey: "2026-1", workDate: "2026-02-31", regHrs: 8, otHrs: 0, sickHrs: 0, compEarnedHrs: 0, compUsedHrs: 0, vacHrs: 0, dhHrs: 0, otherHrs: 0 })).status === 400);
  check("VAL-5", "bad holiday JSON gives 400", (await a.patch("/api/settings", { dhAllowanceByYearJson: "{oops" })).status === 400);
  check("VAL-6", "non-object holiday JSON refused", (await a.patch("/api/settings", { dhAllowanceByYearJson: "null" })).status === 400);
  await a.patch("/api/settings", { dhAllowanceByYearJson: '{"2026":8,"2027":16}' });
  check("VAL-7", "absurd transaction amount refused", (await a.post("/api/financial/transactions", { txDate: today, merchant: "x", amount: 1e300 })).status === 400);
  const wipe = async () => { for (const t of (await txs()).transactions) await a.del(`/api/financial/transactions/${t.id}`); };
  await wipe();
  check("VAL-8", "HTML and emoji stored verbatim", (await a.post("/api/financial/transactions", { txDate: today, merchant: "<img src=x onerror=alert(1)> 🛒", amount: 1 })).status === 201);
  await wipe();

  // --- CSV import ---
  const five = "Date,Merchant,Amount\n2026-03-01,Kroger,84.50\n2026-03-02,Netflix,15.49\n2026-03-02,Netflix,15.49\n";
  const i1 = await imp(five);
  await imp(five);
  let t = await txs();
  check("IMP-1", "re-importing a file adds nothing, but true repeats within a file are kept", i1.json.importedCount === 3 && t.transactions.length === 3, t.transactions.length);
  await wipe();
  await imp("Date,Description,Amount\n03/01/2026,KROGER,-84.50\n03/02/2026,PAYROLL,2000.00\n03/03/2026,ALDI,-20\n");
  t = await txs();
  check("IMP-2", "bank file with negative spending imports as spending", t.summary.totalSpend === 104.5 && t.summary.totalIncome === 2000, t.summary);
  await wipe();
  await imp('\uFEFF"Date","Merchant","Amount"\n2026-03-01,"Smith, Jones ""Co""",(12.34)\n2026-03-02,"Two\nlines",5\n2026-03-03,Three,6\n2026-03-04,Four,7\n');
  t = await txs();
  check("IMP-3", "BOM, quoted commas, line breaks in quotes and (12.34) all parse", t.transactions.length === 4 && t.transactions.some((x) => x.merchant === 'Smith, Jones "Co"' && x.amount === -12.34), t.transactions.map((x) => [x.merchant, x.amount]));
  await wipe();
  await imp("Date,Description,Debit,Credit\n2026-03-01,Kroger,84.50,\n2026-03-02,Payroll,,2000\n");
  t = await txs();
  check("IMP-4", "separate Debit and Credit columns supported", t.summary.totalSpend === 84.5 && t.summary.totalIncome === 2000, t.summary);
  await wipe();
  await imp("Date,Merchant,Amount\n3/1/26,Kroger,5\n2026-13-45,Bad,5\n");
  t = await txs();
  check("IMP-5", "2-digit years parse and impossible dates are skipped", t.transactions.length === 1 && t.transactions[0].txDate === "2026-03-01", t.transactions.map((x) => x.txDate));
  await wipe();
  const big = "Date,Merchant,Amount\n" + Array.from({ length: 20000 }, (_, i) => `2026-0${(i % 9) + 1}-10,Shop ${i},${(i % 90) + 1}.25`).join("\n");
  const rb = await imp(big);
  check("IMP-6", "20,000-row file imports", rb.status === 200 && rb.json.importedCount === 20000, rb.text);
  const page = await a.get("/api/financial/transactions?scope=all");
  check("PAGE-1", "large lists are paged under 500 KB", page.bytes < 500_000, `${Math.round(page.bytes / 1024)} KB`);
  const db = new Database(s.dbPath);
  db.pragma("busy_timeout = 5000");
  const clear = () => db.exec("DELETE FROM transactions");
  clear();
  const ofx = (id) => `<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260301120000<TRNAMT>-9.99<FITID>${id}<NAME>AT&amp;T</STMTTRN>`;
  await a.post("/api/financial/import", { format: "ofx", content: ofx("1") + ofx("2") });
  const o2 = await a.post("/api/financial/import", { format: "ofx", content: ofx("1") + ofx("2") + ofx("3") });
  t = await txs();
  check("IMP-7", "OFX re-import uses bank IDs to skip repeats", t.transactions.length === 3, [t.transactions.length, o2.text]);
  check("IMP-8", "OFX entities decoded", t.transactions[0].merchant === "AT&T", t.transactions[0].merchant);
  clear();
  await imp("Date,Merchant,Amount\n2026-03-01,Las Vegas Hotel,5\n2026-03-01,Matt Smith,6\n2026-03-01,Shell Oil,7\n");
  t = await txs();
  const cat = Object.fromEntries(t.transactions.map((x) => [x.merchant, x.category]));
  check("IMP-9", "auto-category avoids partial-word matches", cat["Las Vegas Hotel"] === "Uncategorized" && cat["Matt Smith"] === "Uncategorized" && cat["Shell Oil"] === "Auto & Fuel", cat);
  clear();

  // --- recurring detection ---
  await imp(`Date,Merchant,Amount\n2026-03-01,Corner Cafe,9\n2026-03-03,Corner Cafe,9.5\n2026-03-04,Corner Cafe,9\n2026-01-07,Netflix,15.49\n2026-02-07,Netflix,15.49\n2026-03-07,Netflix,15.49\n`);
  t = (await a.get("/api/financial/recurring")).json;
  check("REC-1", "monthly charge detected, frequent visits not", t.recurring.length === 1 && t.recurring[0].merchant === "Netflix", t.recurring.map((r) => r.merchant));
  clear();

  // --- search / filter ---
  await imp("Date,Merchant,Amount,Category\n2026-03-01,100% Juice,5,Pets\n2026-03-01,Kroger,6,Groceries\n");
  check("FIND-1", "search treats % literally", (await txs(a, "scope=all&q=%25")).transactions.length === 1);
  check("FIND-2", "category filter works with custom categories", (await txs(a, "scope=all&category=Pets")).transactions.length === 1);
  check("FIND-3", "month and year scopes", (await txs(a, "scope=month&month=2026-03")).transactions.length === 2 && (await txs(a, "scope=year&year=2025")).transactions.length === 0);
  clear();

  // --- debts and payments ---
  const mk = async (o, c = a) => (await c.post("/api/financial/debts", { name: "D", originalBalance: 1000, currentBalance: 100, minPayment: 25, apr: 12, dueDay: 5, ...o })).json.id;
  const d1 = await mk({});
  const over = await a.post(`/api/financial/debts/${d1}/payments`, { amount: 500 });
  let hist = (await a.get(`/api/financial/debts/${d1}`)).json;
  check("DEBT-1", "overpayment is refused or capped so history adds up", over.status === 400 || hist.payments[0].amount === 100, hist.payments);
  const d2 = await mk({ name: "D2", currentBalance: 1000 });
  await a.post(`/api/financial/debts/${d2}/payments`, { amount: 100, paymentDate: addDays(today, -1) });
  await a.post(`/api/financial/debts/${d2}/payments`, { amount: 50, paymentDate: addDays(today, -40) });
  hist = (await a.get(`/api/financial/debts/${d2}`)).json;
  check("DEBT-2", "back-dated payment keeps history balances descending", hist.payments[0].balanceAfter > hist.payments[1].balanceAfter && hist.debt.currentBalance === 850, hist.payments.map((p) => [p.paymentDate, p.balanceAfter]));
  const pd = await a.del(`/api/financial/debts/${d2}/payments?paymentId=${hist.payments[1].id}`);
  check("DEBT-3", "a mistaken payment can be removed and the balance restored", pd.status === 200 && (await a.get(`/api/financial/debts/${d2}`)).json.debt.currentBalance === 950, pd.status);
  const many = await Promise.all(Array.from({ length: 10 }, () => a.post(`/api/financial/debts/${d2}/payments`, { amount: 10 })));
  check("DEBT-4", "10 simultaneous payments all count", many.every((r) => r.status === 200) && (await a.get(`/api/financial/debts/${d2}`)).json.debt.currentBalance <= 900);
  let sum = (await a.get("/api/financial/summary")).json;
  check("SNAP-1", "balance history is recorded as debts change", sum.snapshots.some((x) => x.snapshotDate === today && near(x.debtTotal, sum.kpis.totalDebt)), sum.snapshots);

  // --- accounts ---
  const ac = await a.post("/api/financial/accounts", { name: "Main", accountType: "checking", balance: 1234.56 });
  await a.post("/api/financial/accounts", { name: "Rainy", accountType: "savings", balance: 500 });
  await a.post("/api/financial/accounts", { name: "Visa", accountType: "credit", balance: -300 });
  sum = (await a.get("/api/financial/summary")).json;
  check("ACCT-1", "accounts can be added by hand; credit cards do not reduce cash", ac.status === 201 && sum.kpis.checkingTotal === 1234.56 && sum.kpis.savingsTotal === 500, [ac.status, sum.kpis.checkingTotal, sum.kpis.savingsTotal]);

  // --- bills ---
  const bill = (await a.post("/api/financial/bills", { name: "Power", category: "Utilities", amount: 80, dueDay: 5, frequency: "monthly" })).json.id;
  await a.patch(`/api/financial/bills/${bill}`, { isPaidCurrentPeriod: true });
  const paidNow = (await a.get("/api/financial/summary")).json.bills[0].isPaidCurrentPeriod;
  const cols = db.prepare("PRAGMA table_info(recurring_bills)").all().map((c) => c.name);
  db.prepare("UPDATE recurring_bills SET updated_at=?").run(`${addDays(today, -40)}T00:00:00.000Z`);
  if (cols.includes("paid_on")) db.prepare("UPDATE recurring_bills SET paid_on=?").run(addDays(today, -40));
  const paidLater = (await a.get("/api/financial/summary")).json.bills[0].isPaidCurrentPeriod;
  check("BILL-1", "a monthly bill paid 40 days ago shows as due again", paidNow === true && paidLater === false, [paidNow, paidLater]);
  check("BILL-2", "bill category and frequency are editable", (await a.patch(`/api/financial/bills/${bill}`, { frequency: "annual", category: "Tax" })).status === 200 && (await a.get("/api/financial/summary")).json.bills[0].frequency === "annual");

  // --- household ---
  const b = await addUser(s.base, adm, "bob");
  const c = await addUser(s.base, adm, "carol");
  const e = await addUser(s.base, adm, "erin", false);
  for (const u of [b, c, e]) await mk({ name: "H", currentBalance: 1000 }, u);
  await c.patch("/api/settings", { shareInHousehold: false });
  const hh = (await a.get("/api/home/household")).json;
  check("HOME-1", "household totals include sharing members only", near(hh.totalDebt, sum.kpis.totalDebt + 1000), [hh.totalDebt, sum.kpis.totalDebt]);
  db.exec("DELETE FROM balance_snapshots");
  const ins = db.prepare("INSERT INTO balance_snapshots VALUES (?,?,?,?,?,?,?)");
  ins.run("1", a.id, "2026-01-01", 100, 0, 1000, "x"); ins.run("2", b.id, "2026-01-01", 100, 0, 1000, "x"); ins.run("3", a.id, "2026-01-15", 100, 0, 900, "x");
  const hs = (await a.get("/api/home/household")).json.snapshots;
  check("HOME-2", "household graph does not dip when only one member has a new snapshot", hs[1].debtTotal === 1900, hs.map((x) => x.debtTotal));
  check("HOME-3", "household response has no pay or credential fields", !/hourly|taxRate|simplefin|vacHrs|netOverride/i.test(JSON.stringify(hh)));

  // --- timesheet ---
  const day = (o) => ({ action: "save_day", periodKey: "2026-1", regHrs: 0, otHrs: 0, sickHrs: 0, compEarnedHrs: 0, compUsedHrs: 0, vacHrs: 0, dhHrs: 0, otherHrs: 0, note: "", ...o });
  await a.patch("/api/settings", { hourlyRate: 10, otMultiplier: 1.5, estimatedTaxRate: 0.2, startingVacationHrs: 80, vacationAccrualPerPeriod: 4 });
  const dayRes = await a.patch("/api/timesheet", day({ workDate: "2026-06-10", regHrs: 8, otHrs: 2 }));
  let y = (await a.get("/api/timesheet?view=yearly&year=2026")).json;
  check("TS-1", "a day is counted once in W-2 pay and months", dayRes.status === 200 && y.w2Totals.grossPay === 110 && y.monthlyBreakdown[5].grossPay === 110, [y.w2Totals.grossPay, y.monthlyBreakdown[5].grossPay]);
  const pkey = y.w2Periods.find((p) => p.grossPay > 0);
  check("TS-2", "a day lands in the period that contains its date, whatever key is sent", pkey && pkey.payDate > "2026-06-10" && pkey.payDate < "2026-07-05", pkey);
  check("TS-3", "more than 24 hours in a day refused", (await a.patch("/api/timesheet", day({ workDate: "2026-06-11", regHrs: 20, otHrs: 20 }))).status === 400);
  await a.patch("/api/timesheet", day({ workDate: "2026-07-20", regHrs: 8 }));
  const v1 = (await a.get("/api/timesheet")).json.balances.vacation;
  await a.patch("/api/timesheet", day({ workDate: "2026-07-20" }));
  const v2 = (await a.get("/api/timesheet")).json.balances.vacation;
  check("TS-4", "clearing a period's only day removes its leave accrual", v1 === 88 && v2 === 84, [v1, v2]);
  await a.patch("/api/settings", { payFrequency: "weekly" });
  const w = (await a.get("/api/timesheet?view=yearly&year=2026")).json;
  const hit = w.w2Periods.find((p) => p.grossPay > 0);
  check("TS-5", "after a schedule change hours follow their dates", hit && hit.payDate >= "2026-06-11" && hit.payDate <= "2026-06-26" && w.w2Totals.grossPay === 110, hit);
  await a.patch("/api/settings", { payFrequency: "biweekly" });
  y = (await a.get("/api/timesheet?view=yearly&year=2026")).json;
  const per = (await a.get(`/api/timesheet?periodKey=${y.w2Periods.find((p) => p.grossPay > 0).periodKey}`)).json.period;
  await a.patch("/api/timesheet", { action: "save_period_meta", ...per, actualNetOverride: 77, note: "n" });
  await a.patch("/api/settings", { payFrequency: "monthly" });
  const m = (await a.get("/api/timesheet?view=yearly&year=2026")).json;
  await a.patch("/api/settings", { payFrequency: "biweekly" });
  y = (await a.get("/api/timesheet?view=yearly&year=2026")).json;
  check("TS-6", "a net override never attaches to a different period after a schedule change", near(m.w2Totals.effectiveNet, 88) && near(y.w2Totals.effectiveNet, 77), [m.w2Totals.effectiveNet, y.w2Totals.effectiveNet]);
  for (const f of ["weekly", "biweekly", "semimonthly", "monthly"]) {
    await a.patch("/api/settings", { payFrequency: f });
    const p = (await a.get("/api/timesheet")).json;
    const h = (await a.get("/api/home/timesheet-summary")).json;
    check(`TS-7-${f}`, `${f}: current period contains today; Home agrees with Timesheet`, p.period && p.period.startDate <= today && p.period.endDate >= today && h.currentPeriod.periodKey === p.period.periodKey && h.balances.vacation === p.balances.vacation, [p.period, h.currentPeriod?.periodKey]);
  }
  await a.patch("/api/settings", { payFrequency: "weekly", seedPayday: "2008-01-10" });
  const old = (await a.get("/api/timesheet")).json;
  check("TS-8", "an anchor date many years ago still works", old.period?.startDate <= today && old.period?.endDate >= today, old.period);
  await a.patch("/api/settings", { payFrequency: "biweekly", seedPayday: "2026-01-08" });
  check("TS-9", "nonsense year gives 400", (await a.get("/api/timesheet?view=yearly&year=abc")).status === 400);

  // --- SimpleFIN ---
  mock.mode = "claim403";
  const cl = await a.patch("/api/settings", { simplefinSetupToken: mock.setupToken });
  check("SYNC-1", "a failed token claim is reported, not saved", cl.status >= 400 && !(await a.get("/api/settings")).json.settings.simplefinConfigured, [cl.status]);
  await a.patch("/api/settings", { clearSimplefinToken: true });
  mock.mode = "ok";
  const posted = Math.floor(new Date(`${today}T12:00:00Z`) / 1000);
  mock.accounts = [
    { id: "A1", name: "Everyday", balance: "100.10", org: { name: "Bank" }, transactions: [{ id: "1", posted, amount: "-10.00", description: "KROGER 12", payee: "Kroger" }, { id: "2", posted: 0, pending: true, amount: "-3", description: "PENDING" }] },
    { id: "A2", name: "Rewards Visa", balance: "-250", transactions: [{ id: "1", posted, amount: "-7.00", description: "Shell" }] },
  ];
  await a.patch("/api/settings", { simplefinSetupToken: mock.setupToken });
  const before = (await a.get("/api/financial/summary")).json.kpis.checkingTotal;
  const sy = await a.post("/api/financial/simplefin/sync");
  await a.post("/api/financial/simplefin/sync");
  t = await txs();
  check("SYNC-2", "same transaction ID in two accounts imports both; re-sync adds none; pending skipped", sy.status === 200 && t.transactions.length === 2, [sy.text, t.transactions.length]);
  check("SYNC-3", "synced spending gets a category", t.transactions.some((x) => x.category === "Groceries"), t.transactions.map((x) => x.category));
  check("SYNC-4", "a synced credit card does not reduce checking", near((await a.get("/api/financial/summary")).json.kpis.checkingTotal, before + 100.1), (await a.get("/api/financial/summary")).json.kpis.checkingTotal - before);
  check("SYNC-5", "sync asks for a date range", mock.hits.some((x) => x.includes("start-date=")), mock.hits.slice(-1));
  for (const mode of ["500", "badjson"]) {
    mock.mode = mode;
    const r = await a.post("/api/financial/simplefin/sync");
    check(`SYNC-6-${mode}`, `bank ${mode} gives a readable 502`, r.status === 502 && !/token|JSON|<html/i.test(r.json.error), r.text);
  }
  mock.mode = "hang";
  const t0 = Date.now();
  const hang = await Promise.race([a.post("/api/financial/simplefin/sync").catch(() => ({ status: 0 })), new Promise((r) => setTimeout(() => r({ status: "still waiting" }), 25000))]);
  check("SYNC-7", "an unresponsive bank times out within 25 s", hang.status === 504 || hang.status === 502, [hang.status, Date.now() - t0]);
  mock.mode = "ok";

  // --- export / restore ---
  await a.post("/api/financial/transactions", { txDate: today, merchant: "=HYPERLINK(1)", amount: 3, accountName: 'My "Main"' });
  const csv = (await a.get("/api/export?format=csv")).text;
  check("EXP-1", "CSV neutralises spreadsheet formulas and escapes quotes", !/"=HYPER/.test(csv) && csv.includes('"My ""Main"""'), csv.split("\n").slice(0, 3).join("|"));
  const ex = (await a.get("/api/export")).json;
  check("EXP-2", "JSON backup includes settings and balance history, never the bank token", Boolean(ex.settings && ex.balanceSnapshots) && !/simplefinTokenEnc|passwordHash/.test(JSON.stringify(ex)), Object.keys(ex));
  const rs = await e.post("/api/restore", ex);
  const ex2 = (await e.get("/api/export")).json;
  const cnt = (o) => ["bankAccounts", "debts", "debtPayments", "recurringBills", "transactions", "timesheetDays", "timesheetPeriods", "balanceSnapshots"].map((k) => o[k]?.length).join();
  check("EXP-3", "a backup restores completely into another account", rs.status === 200 && cnt(ex) === cnt(ex2), [rs.status, cnt(ex), cnt(ex2)]);
  const badRestore = await e.post("/api/restore", { app: "LedgerFlow", debts: [{ name: 1 }] });
  check("EXP-4", "a broken backup is refused and changes nothing", badRestore.status === 400 && cnt((await e.get("/api/export")).json) === cnt(ex), badRestore.status);
  await imp(csv);
  check("EXP-5", "re-importing our own CSV export adds nothing", (await txs()).transactions.length === ex.transactions.length, [(await txs()).transactions.length, ex.transactions.length]);
  db.close();
} finally {
  mock.stop();
  s.stop();
}
finish();
