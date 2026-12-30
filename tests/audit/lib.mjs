// Shared helpers for the audit suites. Each suite runs a production build
// against its own throwaway database, so suites can run in parallel.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export async function startServer(port, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lf-audit-"));
  const dbPath = path.join(dir, "ledgerflow.db");
  const log = [];
  const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(port)], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: "production",
      NEXT_TELEMETRY_DISABLED: "1",
      DATABASE_PATH: dbPath,
      SESSION_SECRET: "audit-session-secret-0123456789abcdef",
      LEDGERFLOW_ENCRYPTION_KEY: "ab".repeat(32),
      SIMPLEFIN_ALLOW_INSECURE: "true",
      ...env,
    },
  });
  child.stdout.on("data", (d) => log.push(String(d)));
  child.stderr.on("data", (d) => log.push(String(d)));
  const base = `http://localhost:${port}`;
  for (let i = 0; ; i += 1) {
    try {
      if ((await fetch(`${base}/api/health`)).ok) break;
    } catch {
      // not listening yet
    }
    if (i > 100) throw new Error(`Server did not start:\n${log.join("")}`);
    await new Promise((r) => setTimeout(r, 200));
  }
  return {
    base,
    dbPath,
    log,
    pid: child.pid,
    // Frozen, not killed: connections hang the way they do when a VPN drops.
    pause: () => child.kill("SIGSTOP"),
    resume: () => child.kill("SIGCONT"),
    stop: () => {
      child.kill();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

export class Client {
  constructor(base) {
    this.base = base;
    this.jar = new Map();
  }
  async req(method, url, body, headers = {}) {
    const t = performance.now();
    const res = await fetch(this.base + url, {
      method,
      headers: {
        "Content-Type": "application/json",
        cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "),
        ...headers,
      },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";");
      const i = pair.indexOf("=");
      if (/Max-Age=0/i.test(c)) this.jar.delete(pair.slice(0, i));
      else this.jar.set(pair.slice(0, i), pair.slice(i + 1));
    }
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // not JSON
    }
    return { status: res.status, json, text, headers: res.headers, ms: performance.now() - t, bytes: Buffer.byteLength(text) };
  }
  get(u) { return this.req("GET", u); }
  post(u, b) { return this.req("POST", u, b); }
  patch(u, b) { return this.req("PATCH", u, b); }
  del(u) { return this.req("DELETE", u); }
}

export const PW = "password-1";
export const ADMIN_PW = "admin-pass-1";

export async function setup(base, username = "alice", loadDemoData = false) {
  const c = new Client(base);
  const r = await c.post("/api/auth/setup", {
    username, displayName: username, password: PW, adminPassword: ADMIN_PW, loadDemoData,
  });
  if (r.status !== 200) throw new Error(`setup failed: ${r.status} ${r.text}`);
  c.id = r.json.user.id;
  return c;
}

export async function admin(base) {
  const c = new Client(base);
  await c.post("/api/admin/login", { password: ADMIN_PW });
  return c;
}

export async function addUser(base, adm, username, isHouseholdMember = true) {
  const r = await adm.post("/api/admin/users", { username, displayName: username, password: PW, isHouseholdMember });
  const c = new Client(base);
  await c.post("/api/auth/login", { username, password: PW });
  c.id = r.json.user.id;
  return c;
}

export function recorder(suite) {
  const rows = [];
  const check = (id, name, ok, detail = "") => {
    rows.push({ id, name, ok: Boolean(ok), detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
  };
  const finish = () => {
    for (const r of rows) {
      if (!r.ok || process.env.VERBOSE) console.log(`${r.ok ? "pass" : "FAIL"}  ${r.id}  ${r.name}${r.ok ? "" : `  -> ${String(r.detail).slice(0, 220)}`}`);
    }
    const bad = rows.filter((r) => !r.ok).length;
    console.log(`[${suite}] ${rows.length - bad}/${rows.length} passed`);
    process.exitCode = bad ? 1 : 0;
  };
  return { check, finish };
}

/** Local stand-in for a SimpleFIN Bridge. Set `mock.mode` and `mock.accounts` per test. */
export async function mockSimpleFin(port) {
  const mock = { mode: "ok", accounts: [], hits: [] };
  const server = http.createServer((req, res) => {
    mock.hits.push(`${req.method} ${req.url}`);
    if (req.url.startsWith("/claim")) {
      if (mock.mode === "claim403") { res.statusCode = 403; return res.end("Forbidden"); }
      return res.end(`http://user:pass@localhost:${port}/simplefin`);
    }
    if (mock.mode === "hang") return undefined;
    if (mock.mode === "500") { res.statusCode = 500; return res.end("boom"); }
    if (mock.mode === "badjson") return res.end("<html>nope");
    res.setHeader("Content-Type", "application/json");
    return res.end(JSON.stringify({ errors: [], accounts: mock.accounts }));
  });
  await new Promise((r) => server.listen(port, r));
  mock.setupToken = Buffer.from(`http://localhost:${port}/claim/abc`).toString("base64");
  mock.stop = () => { server.closeAllConnections(); server.close(); };
  return mock;
}

export const isoToday = () => {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
};
export const addDays = (iso, d) => {
  const t = new Date(`${iso}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + d);
  return t.toISOString().slice(0, 10);
};
