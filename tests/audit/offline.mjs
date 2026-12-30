import { createRequire } from "node:module";
import { startServer, recorder, PW, ADMIN_PW } from "./lib.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const { check, finish } = recorder("offline");
const s = await startServer(3306);
const b = await chromium.launch();
try {
  const x = await b.newContext({ viewport: { width: 390, height: 844 } });
  const p = await x.newPage();
  p.setDefaultTimeout(5000);
  const home = p.getByText("Household Debts", { exact: true });
  const seen = async (l, ms = 3000) => l.waitFor({ timeout: ms }).then(() => true, () => false);
  const tab = (n) => p.getByRole("button", { name: n, exact: true }).filter({ visible: true }).first().click();
  await x.request.post(`${s.base}/api/auth/setup`, { data: { username: "alice", displayName: "Alice", password: PW, adminPassword: ADMIN_PW, loadDemoData: true } });
  await p.goto(s.base);
  await home.waitFor();
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.waitForTimeout(800);
  await tab("Timesheet"); await p.getByText("Logged Days").waitFor();
  await tab("Financial"); await p.getByText("All Debts", { exact: true }).waitFor();
  await tab("Settings").catch(async () => { await tab("More"); await tab("Settings"); });
  await p.getByText("Theme Selector").waitFor();
  await p.waitForTimeout(500);

  await x.setOffline(true);
  await p.reload().catch(() => {});
  check("OFF-1", "reopening offline after one visit shows saved data, not sign-in", (await seen(p.getByText(/Household Financials|All Debts|Logged Days/).first())) && !(await p.getByRole("button", { name: "Sign In" }).isVisible()));
  check("OFF-2", "offline banner shown", await seen(p.getByText(/^Offline/), 1000));
  const t = await tab("Timesheet").then(() => seen(p.getByText("Logged Days")), () => false);
  const f = await tab("Financial").then(() => seen(p.getByText("All Debts", { exact: true })), () => false);
  check("OFF-3", "tabs visited earlier open offline", t && f, { t, f });
  await p.getByRole("button", { name: "Add Debt" }).click().catch(() => {});
  await p.getByRole("dialog").getByRole("textbox").first().fill("Offline debt").catch(() => {});
  await p.getByRole("dialog").getByRole("button", { name: "Add Debt" }).click().catch(() => {});
  check("OFF-4", "saving offline explains why it failed", await seen(p.locator("[role=alert]:not(#__next-route-announcer__)").filter({ hasText: /\w/ }).first()));
  await x.setOffline(false);
  await p.reload(); 
  check("OFF-5", "live data and no banner after reconnecting", (await seen(p.getByText("All Debts", { exact: true }), 5000)) && !(await p.getByText(/^Offline/).isVisible()));

  // Server unreachable while the phone still has a network connection (Tailscale down).
  s.pause();
  await tab("Home");
  check("OFF-9", "server down but network up: saved data and banner appear", (await seen(home, 9000)) && (await seen(p.getByText(/^Offline/), 1000)));
  s.resume();
  await tab("Financial");
  await p.getByText("All Debts", { exact: true }).waitFor();
  check("OFF-10", "banner goes away once the server answers", await p.getByText(/^Offline/).waitFor({ state: "detached", timeout: 3000 }).then(() => true, () => false));

  const keys = () => p.evaluate(async () => { const out = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(new URL(r.url).pathname + new URL(r.url).search); return out; });
  await p.evaluate(() => fetch("/api/export?format=json").then((r) => r.text()));
  await p.waitForTimeout(300);
  check("OFF-6", "full backups are never stored in the browser cache", !(await keys()).some((k) => k.startsWith("/api/export")));
  await tab("More"); await tab("Sign Out");
  await p.getByRole("button", { name: "Sign In" }).waitFor();
  await p.waitForTimeout(300);
  const left = (await keys()).filter((k) => k.startsWith("/api/"));
  check("OFF-7", "sign-out removes saved financial data from the device", left.length === 0, left);
  await x.setOffline(true);
  await p.reload().catch(() => {});
  check("OFF-8", "offline after sign-out shows no one's data", !(await seen(home, 1500)));
  await x.setOffline(false);
  const m = await (await x.request.get(`${s.base}/manifest.json`)).json();
  check("PWA-1", "manifest has PNG icons at 192 and 512", ["192x192", "512x512"].every((z) => m.icons.some((i) => i.sizes === z && i.type === "image/png")), m.icons.map((i) => i.sizes));
  const html = await (await x.request.get(s.base)).text();
  const icon = /rel="apple-touch-icon" href="([^"?]+)/.exec(html)?.[1];
  check("PWA-2", "iPhone icon is a PNG that exists", icon?.endsWith(".png") && (await x.request.get(s.base + icon)).ok(), icon);
} finally {
  await b.close();
  s.stop();
}
finish();
