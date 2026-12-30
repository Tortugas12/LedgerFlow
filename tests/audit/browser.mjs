import fs from "node:fs";
import { createRequire } from "node:module";
import { startServer, recorder, PW, ADMIN_PW, isoToday } from "./lib.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const { check, finish } = recorder("browser");
const SHOTS = process.env.SHOTS;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const s = await startServer(3305);
const b = await chromium.launch();
const T = 4000;
const step = async (id, name, fn) => {
  try {
    const r = await fn();
    check(id, name, r === undefined || r === true || (Array.isArray(r) && r[0] === true), Array.isArray(r) ? r.slice(1) : r);
  } catch (e) {
    check(id, name, false, e.message.split("\n").slice(0, 2).join(" "));
  }
};
const nav = (p, n) => p.getByRole("button", { name: n, exact: true }).filter({ visible: true }).first().click();
const errs = [];
const watch = (p) => { p.setDefaultTimeout(T); p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errs.push(m.text())); };
try {
  const x = await b.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
  const p = await x.newPage();
  watch(p);
  await p.goto(s.base);
  await step("UI-1", "setup wizard works using field labels", async () => {
    await p.getByLabel("Your Username").fill("alice");
    await p.getByLabel("Display Name").fill("Alice");
    await p.getByLabel(/User Password/).fill(PW);
    await p.getByLabel(/Admin Password/).fill(ADMIN_PW);
    await p.getByRole("button", { name: "Initialize LedgerFlow" }).click();
    await p.getByText("Household Debts", { exact: true }).waitFor();
  });
  if (!(await p.getByText("Household Debts", { exact: true }).isVisible())) {
    await x.request.post(`${s.base}/api/auth/setup`, { data: { username: "alice", displayName: "Alice", password: PW, adminPassword: ADMIN_PW } });
    await p.reload();
    await p.getByText("Household Debts", { exact: true }).waitFor();
  }
  await step("UI-2", "Home: debt details open and close with Escape, focus returns", async () => {
    const opener = p.getByRole("button", { name: /Dental Financing/ });
    await opener.click();
    await p.getByRole("dialog", { name: "Dental Financing" }).waitFor();
    await p.keyboard.press("Escape");
    await p.getByRole("dialog").waitFor({ state: "detached" });
    return opener.evaluate((e) => e === document.activeElement);
  });
  await step("UI-3", "graph ranges all render", async () => { for (const r of ["YTD", "1 Year", "3 Year", "5 Year", "Cumulative"]) { await p.getByRole("button", { name: r, exact: true }).click(); await p.locator(".recharts-area-curve").first().waitFor(); } });
  await step("UI-4", "Home timesheet summary leads to Timesheet", async () => { await nav(p, "Timesheet Summary"); await p.getByRole("button", { name: /Edit timesheet/ }).click(); await p.getByText("Logged Days").waitFor(); });
  await step("UI-5", "timesheet day can be edited using the keyboard only", async () => {
    const cell = p.locator("tbody tr").nth(1).getByRole("button");
    await cell.focus();
    await p.keyboard.press("Enter");
    await p.getByRole("dialog").waitFor();
    const inside = await p.evaluate(() => document.querySelector("[role=dialog]").contains(document.activeElement));
    for (let i = 0; i < 20; i += 1) await p.keyboard.press("Tab");
    const trapped = await p.evaluate(() => document.querySelector("[role=dialog]").contains(document.activeElement));
    return [inside && trapped, { inside, trapped }];
  });
  await step("UI-6", "saving more than 24 hours shows an error and keeps the form", async () => {
    if (!(await p.getByRole("dialog").isVisible())) await p.locator("tbody tr").nth(1).click();
    await p.getByRole("textbox", { name: /^Regular/ }).fill("30");
    await p.getByRole("button", { name: "Save Day" }).click();
    await p.locator("[role=alert]:not(#__next-route-announcer__)").filter({ hasText: /\w/ }).first().waitFor();
    await p.getByRole("textbox", { name: /^Regular/ }).fill("7.25");
    await p.getByRole("button", { name: "Save Day" }).click();
    await p.getByRole("dialog").waitFor({ state: "detached" });
    await p.locator("tbody").getByText("7.25").first().waitFor();
  });
  await p.keyboard.press("Escape");
  await step("UI-7", "override, monthly and yearly views", async () => {
    await p.getByText("Paystub Actual Net Override").click();
    await p.getByLabel("Actual Net Pay Override").fill("1500");
    await p.getByRole("button", { name: /Save Override/ }).click();
    await p.getByText("Actual Net", { exact: true }).waitFor();
    await p.getByRole("button", { name: "Reset to Estimate" }).click();
    await p.getByText("Est. Net", { exact: true }).waitFor();
    await nav(p, "monthly"); await p.getByText("Total Hours").waitFor();
    await nav(p, "yearly"); await p.getByText("W-2 Gross YTD").waitFor();
  });
  await nav(p, "Financial");
  await step("UI-8", "debt add, edit, history, delete", async () => {
    await p.getByRole("button", { name: "Add Debt" }).click();
    const d = p.getByRole("dialog");
    await d.getByLabel("Name").fill("Test Loan");
    await d.getByLabel(/Due Day/).fill("28");
    await d.getByLabel(/Current Balance/).fill("500");
    await d.getByLabel(/Original Balance/).fill("1000");
    await d.getByRole("button", { name: "Add Debt" }).click();
    await d.waitFor({ state: "detached" });
    await p.getByText(/Due day 28/).waitFor();
    p.once("dialog", (q) => q.accept());
    await p.getByRole("button", { name: /Delete debt.*Test Loan/ }).click();
    await p.getByText("Test Loan", { exact: true }).waitFor({ state: "detached" });
  });
  await p.keyboard.press("Escape");
  await step("UI-9", "bill can be added and ticked", async () => {
    await p.getByRole("button", { name: "Add Bill" }).click();
    const d = p.getByRole("dialog");
    await d.getByLabel("Name").fill("Water Co");
    await d.getByLabel(/Amount/).fill("41");
    await d.getByRole("button", { name: "Add Bill" }).click();
    await d.waitFor({ state: "detached" });
    await p.getByRole("button", { name: /Mark Water Co/ }).click();
    await p.locator("[aria-pressed=true]").filter({ hasText: "Water Co" }).waitFor();
  });
  await p.keyboard.press("Escape");
  await step("UI-10", "bank account can be added", async () => {
    await p.getByRole("button", { name: "Add Account" }).click();
    const d = p.getByRole("dialog");
    await d.getByLabel("Name").fill("Vacation Fund");
    await d.getByLabel(/Balance/).fill("321");
    await d.getByRole("button", { name: "Add Account" }).click();
    await p.getByText("Vacation Fund").waitFor();
  });
  await p.keyboard.press("Escape");
  await step("UI-11", "a failed save tells the user", async () => {
    await p.route("**/api/financial/debts", (r) => r.fulfill({ status: 500, body: "{}" }));
    await p.getByRole("button", { name: "Add Debt" }).click();
    await p.getByRole("dialog").getByRole("textbox").first().fill("Fails");
    await p.getByRole("dialog").getByRole("button", { name: "Add Debt" }).click();
    await p.locator("[role=alert]:not(#__next-route-announcer__)").filter({ hasText: /\w/ }).first().waitFor();
  });
  await p.unroute("**/api/financial/debts");
  await p.keyboard.press("Escape");
  await nav(p, "spend");
  await step("UI-12", "search keeps focus while typing", async () => {
    const q = p.getByPlaceholder("Search merchant or category...");
    await q.click();
    await p.keyboard.type("kroger", { delay: 100 });
    await p.waitForTimeout(700);
    const v = await q.inputValue();
    await q.fill("");
    return [v === "kroger", v];
  });
  await step("UI-13", "transaction can be added and deleted", async () => {
    await p.getByRole("button", { name: "Add Transaction" }).click();
    const d = p.getByRole("dialog");
    await d.getByLabel("Merchant").fill("Zebra Shop");
    await d.getByLabel(/Amount/).fill("12.50");
    await d.getByRole("button", { name: "Add Transaction" }).click();
    await p.getByText("Zebra Shop").waitFor();
    p.once("dialog", (q) => q.accept());
    await p.getByRole("button", { name: /Delete.*Zebra Shop/ }).click();
    await p.getByText("Zebra Shop").waitFor({ state: "detached" });
  });
  await p.keyboard.press("Escape");
  await step("UI-14", "import keeps custom categories visible", async () => {
    await p.getByRole("button", { name: "Import CSV/OFX" }).click();
    await p.getByRole("dialog").locator("textarea").fill(`Date,Merchant,Amount,Category\n${isoToday()},Pet Barn,20,Pets\n`);
    await p.getByRole("dialog").getByRole("button", { name: "Import", exact: true }).click();
    const row = p.locator("tbody tr", { hasText: "Pet Barn" });
    await row.waitFor();
    const v = await row.locator("select").evaluate((e) => e.options[e.selectedIndex]?.text);
    return [v === "Pets", v];
  });
  await p.keyboard.press("Escape");
  await nav(p, "snowball");
  await step("UI-15", "slider and payment logging; unpayable plan is not shown as debt-free", async () => {
    const before = await p.getByText("Debt-Free Date").locator("xpath=..").innerText();
    await p.locator("input[type=range]").fill("2000");
    const after = await p.getByText("Debt-Free Date").locator("xpath=..").innerText();
    await p.getByRole("button", { name: /Log Payment/ }).first().click();
    await p.getByRole("dialog").getByRole("button", { name: "Record Payment" }).click();
    await p.getByText("Payment logged.").waitFor();
    await x.request.post(`${s.base}/api/financial/debts`, { data: { name: "Hopeless", originalBalance: 50000, currentBalance: 50000, minPayment: 10, apr: 29, dueDay: 1 } });
    await nav(p, "summary"); await nav(p, "snowball");
    await p.locator("input[type=range]").fill("0");
    const never = await p.getByText("Debt-Free Date").locator("xpath=..").innerText();
    return [before !== after && !/20\d\d/.test(never), before, after, never];
  });
  await p.keyboard.press("Escape");
  await nav(p, "Settings");
  await step("UI-16", "settings save, reload and keep; accruals are editable", async () => {
    await p.getByLabel(/Hourly Base Rate/).fill("41.5");
    await p.getByLabel(/Vacation Accrual/).fill("5");
    await p.getByRole("button", { name: "Save Settings" }).click();
    await p.getByText("Settings saved.").waitFor();
    await p.reload();
    await nav(p, "Settings");
    return [(await p.getByLabel(/Hourly Base Rate/).inputValue()) === "41.5"];
  });
  await step("UI-17", "help search", async () => { await nav(p, "Help & Guide"); await p.getByPlaceholder("Search help topics...").fill("avalanche"); await p.getByText("Snowball vs. Avalanche Waterfall").waitFor(); });
  await step("UI-18", "admin console: unlock, create, lock", async () => {
    await nav(p, "Admin Console");
    await p.getByPlaceholder("Enter separate Admin password").fill(ADMIN_PW);
    await p.getByRole("button", { name: "Unlock Admin Console" }).click();
    await p.getByRole("button", { name: "Add User" }).click();
    const d = p.getByRole("dialog");
    await d.getByLabel("Username").fill("bob"); await d.getByLabel("Display Name").fill("Bob"); await d.getByLabel(/Password/).fill(PW);
    await d.getByRole("button", { name: "Create User" }).click();
    await p.getByText("@bob").waitFor();
    await p.getByRole("button", { name: "Lock" }).click();
    await p.getByRole("button", { name: "Unlock Admin Console" }).waitFor();
  });
  await step("UI-19", "an expired session returns to sign-in with an explanation", async () => {
    await x.clearCookies();
    await nav(p, "Financial");
    await p.getByRole("button", { name: "Sign In" }).waitFor();
    await p.getByText(/session/i).first().waitFor();
  });
  // Deliberate failures above log nothing here; anything left is a real defect.
  check("UI-20", "no browser errors during the whole walk-through", errs.length === 0, [...new Set(errs)].slice(0, 3));
  await x.close();

  // --- layout and accessibility, every screen, 5 widths ---
  const y = await b.newContext({ serviceWorkers: "block", reducedMotion: "reduce" });
  await y.request.post(`${s.base}/api/auth/login`, { data: { username: "alice", password: PW } });
  const l = await y.newPage();
  watch(l);
  await l.goto(s.base);
  await l.getByText("Household Debts", { exact: true }).waitFor();
  const screens = [["Home", "Household Financials"], ["Home", "Timesheet Summary"], ["Timesheet", "Pay Period"], ["Timesheet", "monthly"], ["Timesheet", "yearly"], ["Financial", "summary"], ["Financial", "spend"], ["Financial", "snowball"], ["Settings"], ["Help & Guide"], ["Admin Console"]];
  const overflow = []; const unlabeled = new Set(); const small = new Set(); const clipped = [];
  const visit = async ([main, sub]) => {
    const direct = l.getByRole("button", { name: main, exact: true }).filter({ visible: true }).first();
    if (!(await direct.isVisible())) await nav(l, "More");
    await nav(l, main);
    if (sub) await nav(l, sub);
    await l.waitForTimeout(250);
  };
  for (const w of [360, 390, 768, 959, 960, 1440]) {
    await l.setViewportSize({ width: w, height: 800 });
    for (const sc of screens) {
      await visit(sc);
      const r = await l.evaluate(() => {
        const vis = (e) => e.offsetParent !== null || getComputedStyle(e).position === "fixed";
        const name = (e) => e.getAttribute("aria-label") || e.labels?.[0]?.textContent || e.textContent.trim() || e.title || "";
        return {
          over: document.documentElement.scrollWidth - innerWidth,
          bad: [...document.querySelectorAll("input,select,textarea,button")].filter((e) => vis(e) && !(e.tagName === "SELECT" || e.tagName === "INPUT" || e.tagName === "TEXTAREA" ? e.getAttribute("aria-label") || e.labels?.length : name(e))).map((e) => e.outerHTML.slice(0, 90)),
          small: innerWidth < 700 ? [...document.querySelectorAll("button,a")].filter(vis).map((e) => [e.getBoundingClientRect(), e]).filter(([q]) => q.width > 0 && (q.width < 24 || q.height < 24)).map(([q, e]) => `${name(e).slice(0, 30)} ${Math.round(q.width)}x${Math.round(q.height)}`) : [],
        };
      });
      if (r.over > 0) overflow.push(`${sc.join("/")}@${w}:+${r.over}`);
      r.bad.forEach((q) => unlabeled.add(q));
      r.small.forEach((q) => small.add(q));
      if (w === 360) for (const h of await l.getByRole("button", { name: /^Help: / }).filter({ visible: true }).all()) {
        await h.click();
        const box = await l.locator("[role=dialog],[role=note]").last().boundingBox();
        if (box && (box.x < 0 || box.x + box.width > w)) clipped.push(`${await h.getAttribute("aria-label")} x=${Math.round(box.x)}`);
        await l.mouse.click(2, 2);
      }
    }
  }
  check("LAY-1", "no sideways page scroll on any screen, 360 to 1440 px", overflow.length === 0, overflow);
  check("LAY-2", "help pop-ups stay on screen on a phone", clipped.length === 0, clipped);
  check("A11Y-1", "every control has an accessible name", unlabeled.size === 0, `${unlabeled.size} unnamed, e.g. ${[...unlabeled].slice(0, 2)}`);
  check("A11Y-2", "touch targets are at least 24 px", small.size === 0, [...small].slice(0, 6));

  if (SHOTS) for (const [w, h, tag] of [[390, 844, "phone"], [1440, 900, "desktop"]]) {
    await l.setViewportSize({ width: w, height: h });
    for (const sc of screens) {
      await visit(sc);
      await l.waitForTimeout(1600); // chart drawing animation
      for (const th of ["financial", "midnight-slate", "nordic", "emerald-terminal", "warm-paper"]) for (const mode of ["light", "dark"]) {
        await l.evaluate(([t, m]) => { document.documentElement.dataset.theme = t; document.documentElement.dataset.mode = m; }, [th, mode]);
        await l.waitForTimeout(40);
        await l.screenshot({ path: `${SHOTS}/${tag}_${sc.join("-").replace(/\W+/g, "-")}_${th}_${mode}.png`.toLowerCase() });
      }
    }
  }
  await y.close();
} finally {
  await b.close();
  s.stop();
}
finish();
