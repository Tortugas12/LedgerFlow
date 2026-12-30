import crypto from "node:crypto";
import { startServer, setup, admin, addUser, Client, recorder, PW, ADMIN_PW } from "./lib.mjs";

const { check, finish } = recorder("security");
const s = await startServer(3301);
const s2 = await startServer(3302, { SESSION_SECRET: "change-me-to-a-64-char-hex-string-from-openssl-rand-hex-32" });
try {
  // --- setup ---
  const anon = new Client(s.base);
  check("SETUP-1", "status reports setup needed", (await anon.get("/api/auth/status")).json.needsSetup === true);
  check("SETUP-2", "short password rejected", (await anon.post("/api/auth/setup", { username: "aa", displayName: "a", password: "short", adminPassword: ADMIN_PW })).status === 400);
  const race = await Promise.all(["race1", "race2", "race3"].map((u) => new Client(s2.base).post("/api/auth/setup", { username: u, displayName: u, password: PW, adminPassword: ADMIN_PW, loadDemoData: false })));
  check("SETUP-3", "simultaneous setups create exactly one account", race.filter((r) => r.status === 200).length === 1, race.map((r) => r.status));
  const a = await setup(s.base, "alice", true);
  check("SETUP-4", "setup cannot run twice", (await anon.post("/api/auth/setup", { username: "zz", displayName: "z", password: PW, adminPassword: ADMIN_PW })).status === 409);

  const adm = await admin(s.base);
  const b = await addUser(s.base, adm, "bob");

  // --- route protection ---
  const userRoutes = [
    ["GET", "/api/home/household"], ["GET", "/api/home/timesheet-summary"], ["GET", "/api/timesheet"], ["PATCH", "/api/timesheet"],
    ["GET", "/api/settings"], ["PATCH", "/api/settings"], ["GET", "/api/export"], ["GET", "/api/financial/summary"],
    ["GET", "/api/financial/transactions"], ["POST", "/api/financial/transactions"], ["PATCH", "/api/financial/transactions/x"], ["DELETE", "/api/financial/transactions/x"],
    ["POST", "/api/financial/debts"], ["GET", "/api/financial/debts/x"], ["PATCH", "/api/financial/debts/x"], ["DELETE", "/api/financial/debts/x"], ["POST", "/api/financial/debts/x/payments"],
    ["POST", "/api/financial/bills"], ["PATCH", "/api/financial/bills/x"], ["DELETE", "/api/financial/bills/x"],
    ["POST", "/api/financial/import"], ["POST", "/api/financial/simplefin/sync"],
  ];
  const adminRoutes = [["GET", "/api/admin/users"], ["POST", "/api/admin/users"], ["PATCH", "/api/admin/users/x"], ["DELETE", "/api/admin/users/x"]];
  const open = [];
  for (const [m, u] of [...userRoutes, ...adminRoutes]) if ((await anon.req(m, u, m === "GET" ? undefined : {})).status !== 401) open.push(`${m} ${u}`);
  check("AUTH-1", "every protected route rejects signed-out requests", open.length === 0, open);
  const adminLeak = [];
  for (const [m, u] of userRoutes) if ((await adm.req(m, u, m === "GET" ? undefined : {})).status !== 401) adminLeak.push(`${m} ${u}`);
  check("AUTH-2", "admin session cannot reach any user route", adminLeak.length === 0, adminLeak);
  const userLeak = [];
  for (const [m, u] of adminRoutes) if ((await a.req(m, u, m === "GET" ? undefined : {})).status !== 401) userLeak.push(`${m} ${u}`);
  check("AUTH-3", "user session cannot reach admin routes", userLeak.length === 0, userLeak);

  // --- cross-user access ---
  const sum = (await a.get("/api/financial/summary")).json;
  const tx = (await a.get("/api/financial/transactions?scope=all")).json.transactions[0];
  const cross = [
    await b.get(`/api/financial/debts/${sum.debts[0].id}`), await b.patch(`/api/financial/debts/${sum.debts[0].id}`, { name: "x" }), await b.del(`/api/financial/debts/${sum.debts[0].id}`),
    await b.post(`/api/financial/debts/${sum.debts[0].id}/payments`, { amount: 5 }), await b.patch(`/api/financial/bills/${sum.bills[0].id}`, { amount: 1 }), await b.del(`/api/financial/bills/${sum.bills[0].id}`),
    await b.patch(`/api/financial/transactions/${tx.id}`, { category: "x" }), await b.del(`/api/financial/transactions/${tx.id}`),
  ].map((r) => r.status);
  check("AUTH-4", "users cannot read or change each other's records", cross.every((x) => x === 404), cross);

  // --- blind admin ---
  const au = await adm.get("/api/admin/users");
  check("ADMIN-1", "admin list exposes account fields only", Object.keys(au.json.users[0]).sort().join() === "createdAt,displayName,id,isActive,isHouseholdMember,lastLoginAt,updatedAt,username", Object.keys(au.json.users[0]));
  check("ADMIN-2", "duplicate username refused", (await adm.post("/api/admin/users", { username: "BOB", displayName: "x", password: PW })).status === 409);

  // --- sessions ---
  const tok = a.jar.get("lf_session");
  const forged = new Client(s.base);
  forged.jar.set("lf_session", tok.slice(0, -2) + (tok.endsWith("AA") ? "BB" : "AA"));
  check("SESS-1", "tampered cookie rejected", (await forged.get("/api/settings")).status === 401);
  forged.jar.set("lf_admin_session", tok);
  check("SESS-2", "user token rejected as admin token", (await forged.get("/api/admin/users")).status === 401);
  const b2 = new Client(s.base);
  await b2.post("/api/auth/login", { username: "bob", password: PW });
  const copied = new Client(s.base);
  copied.jar = new Map(b2.jar);
  await b2.post("/api/auth/logout");
  check("SESS-3", "copied cookie stops working after sign-out", (await copied.get("/api/settings")).status === 401);
  check("SESS-4", "signing out one device leaves others signed in", (await b.get("/api/settings")).status === 200);
  await adm.patch(`/api/admin/users/${b.id}`, { newPassword: "brand-new-pass" });
  check("SESS-5", "password reset ends existing sessions", (await b.get("/api/settings")).status === 401);
  const b3 = new Client(s.base);
  check("SESS-6", "new password works", (await b3.post("/api/auth/login", { username: "Bob ", password: "brand-new-pass" })).status === 200);
  await adm.patch(`/api/admin/users/${b.id}`, { isActive: false });
  check("SESS-7", "disabled user loses access at once", (await b3.get("/api/settings")).status === 401);
  check("SESS-8", "disabled user cannot sign in", (await new Client(s.base).post("/api/auth/login", { username: "bob", password: "brand-new-pass" })).status === 401);
  const admCopy = new Client(s.base);
  admCopy.jar = new Map(adm.jar);
  const adm2 = await admin(s.base);
  const adm2Copy = new Client(s.base);
  adm2Copy.jar = new Map(adm2.jar);
  await adm2.post("/api/admin/logout");
  check("SESS-9", "copied admin cookie stops working after Lock", (await adm2Copy.get("/api/admin/users")).status === 401);
  const payload = Buffer.from(JSON.stringify({ sub: race.find((r) => r.status === 200)?.json.user.id, scope: "user", iat: 0, exp: 4e9 })).toString("base64url");
  const sig = crypto.createHmac("sha256", "change-me-to-a-64-char-hex-string-from-openssl-rand-hex-32").update(payload).digest("base64url");
  const forge = new Client(s2.base);
  forge.jar.set("lf_session", `${payload}.${sig}`);
  check("SESS-10", "published example SESSION_SECRET cannot be used to forge a login", (await forge.get("/api/settings")).status === 401);

  // --- own password ---
  const pwRes = await a.post("/api/auth/password", { currentPassword: PW, newPassword: "second-pass-2" });
  check("PW-1", "user can change their own password", pwRes.status === 200, pwRes.status);
  check("PW-2", "wrong current password refused", (await a.post("/api/auth/password", { currentPassword: "nope", newPassword: "second-pass-3" })).status === 403);

  // --- delete removes everything ---
  const c = await addUser(s.base, adm, "carol");
  await c.post("/api/financial/debts", { name: "d", originalBalance: 5, currentBalance: 5, minPayment: 1, apr: 1 });
  check("ADMIN-3", "delete succeeds", (await adm.del(`/api/admin/users/${c.id}`)).status === 200);
  const { default: Database } = await import("better-sqlite3");
  const db = new Database(s.dbPath, { readonly: true });
  const left = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((t) => t.name)
    .filter((t) => db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === "user_id"))
    .filter((t) => db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE user_id=?`).get(c.id).n > 0);
  db.close();
  check("ADMIN-4", "deleting a user removes all of their rows", left.length === 0, left);

  // --- household visibility of excluded users ---
  const x = await addUser(s.base, adm, "excluded", false);
  check("PRIV-1", "a user excluded from the household cannot read household finances", (await x.get("/api/home/household")).json.totalDebt === 0, (await x.get("/api/home/household")).json.totalDebt);

  // --- headers, cross-site ---
  const h = (await anon.get("/")).headers;
  check("HDR-1", "framing and sniffing protections present", h.get("x-frame-options") === "DENY" && h.get("x-content-type-options") === "nosniff");
  check("HDR-2", "content security policy present", Boolean(h.get("content-security-policy")));
  check("HDR-3", "API responses are marked no-store", /no-store/.test((await a.get("/api/financial/summary")).headers.get("cache-control") ?? ""), (await a.get("/api/financial/summary")).headers.get("cache-control"));
  check("CSRF-1", "cross-site write refused even with a cookie", (await a.req("POST", "/api/financial/debts", { name: "x", originalBalance: 1, currentBalance: 1, minPayment: 1, apr: 1 }, { origin: "https://evil.example" })).status === 403);

  // --- brute force (last: locks accounts) ---
  const st = [];
  for (let i = 0; i < 15; i += 1) st.push((await anon.post("/api/auth/login", { username: "alice", password: "wrong" })).status);
  check("BRUTE-1", "repeated wrong passwords are throttled", st.includes(429), [...new Set(st)]);
  const st2 = [];
  for (let i = 0; i < 15; i += 1) st2.push((await anon.post("/api/admin/login", { password: "wrong" })).status);
  check("BRUTE-2", "repeated wrong admin passwords are throttled", st2.includes(429), [...new Set(st2)]);
  check("BRUTE-3", "existing session survives a throttle", (await a.get("/api/settings")).status === 200);
  check("LOG-1", "no passwords in server log", !s.log.join("").includes(PW));
} finally {
  s.stop();
  s2.stop();
}
finish();
