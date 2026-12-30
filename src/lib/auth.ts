import crypto from "crypto";
import fs from "fs";
import path from "path";
import { cookies } from "next/headers";
import { promisify } from "util";
import { and, eq, lt, ne } from "drizzle-orm";
import { getDb } from "@/db";
import { appSettings, sessions, users } from "@/db/schema";

export const USER_COOKIE_NAME = "lf_session";
export const ADMIN_COOKIE_NAME = "lf_admin_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14; // 14 days
const ADMIN_SESSION_TTL_SECONDS = 60 * 60 * 4; // 4 hours

let cachedSessionSecret: string | null = null;

function getSessionSecret(): string {
  const fromEnv = (process.env.SESSION_SECRET ?? "").trim();
  // The placeholder in .env.example is public, so signing with it would let anyone forge a login.
  if (fromEnv.length >= 16 && !fromEnv.startsWith("change-me")) {
    return fromEnv;
  }
  if (cachedSessionSecret) return cachedSessionSecret;
  if (fromEnv.length > 0) {
    console.warn("SESSION_SECRET is too short or still the example value. Using a generated secret instead.");
  }

  const dbPath = process.env.DATABASE_PATH || path.join(process.cwd(), "data", "ledgerflow.db");
  const secretFile = path.join(path.dirname(dbPath), ".session_secret");
  try {
    if (fs.existsSync(secretFile)) {
      const stored = fs.readFileSync(secretFile, "utf8").trim();
      if (stored.length >= 32) {
        cachedSessionSecret = stored;
        return stored;
      }
    }
    fs.mkdirSync(path.dirname(secretFile), { recursive: true });
    const generated = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    cachedSessionSecret = generated;
    return generated;
  } catch {
    cachedSessionSecret = crypto.randomBytes(32).toString("hex");
    return cachedSessionSecret;
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.startsWith("scrypt:")) return false;
  const parts = storedHash.split(":");
  if (parts.length !== 3) return false;
  const [, salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = crypto.scryptSync(password, salt, expected.length);
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

const scryptAsync = promisify<string, string, number, Buffer>(crypto.scrypt);

/** Like hashPassword, but runs off the main thread so sign-ins never stall other requests. */
export async function hashPasswordAsync(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString("hex");
  return `scrypt:${salt}:${(await scryptAsync(password, salt, 64)).toString("hex")}`;
}

const DUMMY_HASH = `scrypt:${"0".repeat(32)}:${"0".repeat(128)}`;

/** Pass null when the account does not exist: the same work is done, so timing reveals nothing. */
export async function verifyPasswordAsync(password: string, storedHash: string | null): Promise<boolean> {
  const [scheme, salt, hashHex] = (storedHash ?? DUMMY_HASH).split(":");
  if (scheme !== "scrypt" || !salt || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = await scryptAsync(password, salt, expected.length);
  return storedHash !== null && crypto.timingSafeEqual(actual, expected);
}

interface SessionPayload {
  sub: string;
  sid?: string;
  scope: "user" | "admin";
  iat: number;
  exp: number;
}

function base64UrlEncode(input: string): string {
  return Buffer.from(input, "utf8").toString("base64url");
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, "base64url").toString("utf8");
}

export function signSessionToken(sub: string, scope: "user" | "admin", sid?: string): string {
  const now = Math.floor(Date.now() / 1000);
  const ttl = scope === "admin" ? ADMIN_SESSION_TTL_SECONDS : SESSION_TTL_SECONDS;
  const payload: SessionPayload = { sub, sid, scope, iat: now, exp: now + ttl };
  const data = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto.createHmac("sha256", getSessionSecret()).update(data).digest("base64url");
  return `${data}.${sig}`;
}

export function verifySessionToken(
  token: string | undefined | null,
  expectedScope: "user" | "admin"
): SessionPayload | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expectedSig = crypto.createHmac("sha256", getSessionSecret()).update(data).digest("base64url");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    const payload = JSON.parse(base64UrlDecode(data)) as SessionPayload;
    if (payload.scope !== expectedScope) return null;
    if (!payload.sub || typeof payload.exp !== "number") return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function shouldUseSecureCookie(): boolean {
  return process.env.COOKIE_SECURE === "true";
}

const COOKIE_FOR = { user: USER_COOKIE_NAME, admin: ADMIN_COOKIE_NAME } as const;
const ADMIN_SUBJECT = "blind-admin";

async function writeCookie(name: string, value: string, maxAge: number): Promise<void> {
  (await cookies()).set(name, value, {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(),
    path: "/",
    maxAge,
  });
}

/** Starts a session that can be ended server-side, and sets its cookie. */
async function startSession(sub: string, scope: "user" | "admin"): Promise<void> {
  const db = getDb();
  const now = new Date();
  const ttl = scope === "admin" ? ADMIN_SESSION_TTL_SECONDS : SESSION_TTL_SECONDS;
  const id = crypto.randomBytes(18).toString("base64url");
  db.delete(sessions).where(lt(sessions.expiresAt, now.toISOString())).run();
  db.insert(sessions)
    .values({
      id,
      userId: scope === "user" ? sub : null,
      scope,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + ttl * 1000).toISOString(),
    })
    .run();
  await writeCookie(COOKIE_FOR[scope], signSessionToken(sub, scope, id), ttl);
}

async function readSession(scope: "user" | "admin"): Promise<SessionPayload | null> {
  const payload = verifySessionToken((await cookies()).get(COOKIE_FOR[scope])?.value, scope);
  if (!payload?.sid) return null;
  const row = getDb()
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(eq(sessions.id, payload.sid), eq(sessions.scope, scope)))
    .get();
  return row ? payload : null;
}

async function endSession(scope: "user" | "admin"): Promise<void> {
  const payload = await readSession(scope);
  if (payload?.sid) getDb().delete(sessions).where(eq(sessions.id, payload.sid)).run();
  await writeCookie(COOKIE_FOR[scope], "", 0);
}

export const setUserSessionCookie = (userId: string) => startSession(userId, "user");
export const clearUserSessionCookie = () => endSession("user");
export const setAdminSessionCookie = () => startSession(ADMIN_SUBJECT, "admin");
export const clearAdminSessionCookie = () => endSession("admin");

/** Signs a user out everywhere, optionally keeping the session making this request. */
export async function endUserSessions(userId: string, keepCurrent = false): Promise<void> {
  const current = keepCurrent ? (await readSession("user"))?.sid : undefined;
  getDb()
    .delete(sessions)
    .where(current ? and(eq(sessions.userId, userId), ne(sessions.id, current)) : eq(sessions.userId, userId))
    .run();
}

export interface AuthenticatedUser {
  id: string;
  username: string;
  displayName: string;
  isActive: boolean;
  isHouseholdMember: boolean;
  theme: string;
  themeMode: string;
}

export async function getSessionUser(): Promise<AuthenticatedUser | null> {
  const payload = await readSession("user");
  if (!payload) return null;

  const db = getDb();
  const row = db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      isActive: users.isActive,
      isHouseholdMember: users.isHouseholdMember,
      theme: users.theme,
      themeMode: users.themeMode,
    })
    .from(users)
    .where(eq(users.id, payload.sub))
    .get();

  if (!row || !row.isActive) return null;
  return row;
}

export async function isAdminAuthenticated(): Promise<boolean> {
  return (await readSession("admin")) !== null;
}

export function hasAdminPasswordConfigured(): boolean {
  if ((process.env.ADMIN_PASSWORD ?? "").trim().length > 0) return true;
  const db = getDb();
  const row = db
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.key, "admin_password_hash"))
    .get();
  return Boolean(row?.value);
}

export async function verifyAdminPassword(candidate: string): Promise<boolean> {
  if (!candidate) return false;
  const db = getDb();
  const row = db
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.key, "admin_password_hash"))
    .get();

  if (row?.value) {
    return verifyPasswordAsync(candidate, row.value);
  }

  const envPw = (process.env.ADMIN_PASSWORD ?? "").trim();
  if (envPw.length > 0) {
    const a = Buffer.from(candidate, "utf8");
    const b = Buffer.from(envPw, "utf8");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  return false;
}

export function setAdminPasswordHash(hash: string): void {
  const db = getDb();
  const now = new Date().toISOString();
  db.insert(appSettings)
    .values({ key: "admin_password_hash", value: hash, updatedAt: now })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value: hash, updatedAt: now },
    })
    .run();
}
