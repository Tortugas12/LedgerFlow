import crypto from "crypto";
import fs from "fs";
import path from "path";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { appSettings, users } from "@/db/schema";

export const USER_COOKIE_NAME = "lf_session";
export const ADMIN_COOKIE_NAME = "lf_admin_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14; // 14 days
const ADMIN_SESSION_TTL_SECONDS = 60 * 60 * 4; // 4 hours

let cachedSessionSecret: string | null = null;

function getSessionSecret(): string {
  const fromEnv = (process.env.SESSION_SECRET ?? "").trim();
  if (fromEnv.length >= 16) {
    return fromEnv;
  }
  if (cachedSessionSecret) return cachedSessionSecret;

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

interface SessionPayload {
  sub: string;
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

export function signSessionToken(sub: string, scope: "user" | "admin"): string {
  const now = Math.floor(Date.now() / 1000);
  const ttl = scope === "admin" ? ADMIN_SESSION_TTL_SECONDS : SESSION_TTL_SECONDS;
  const payload: SessionPayload = { sub, scope, iat: now, exp: now + ttl };
  const data = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(data)
    .digest("base64url");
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
  const expectedSig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(data)
    .digest("base64url");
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

export function setUserSessionCookie(userId: string): void {
  const token = signSessionToken(userId, "user");
  cookies().set(USER_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(),
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearUserSessionCookie(): void {
  cookies().set(USER_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(),
    path: "/",
    maxAge: 0,
  });
}

export function setAdminSessionCookie(): void {
  const token = signSessionToken("blind-admin", "admin");
  cookies().set(ADMIN_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(),
    path: "/",
    maxAge: ADMIN_SESSION_TTL_SECONDS,
  });
}

export function clearAdminSessionCookie(): void {
  cookies().set(ADMIN_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(),
    path: "/",
    maxAge: 0,
  });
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

export function getSessionUser(): AuthenticatedUser | null {
  const token = cookies().get(USER_COOKIE_NAME)?.value;
  const payload = verifySessionToken(token, "user");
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

export function isAdminAuthenticated(): boolean {
  const token = cookies().get(ADMIN_COOKIE_NAME)?.value;
  return verifySessionToken(token, "admin") !== null;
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

export function verifyAdminPassword(candidate: string): boolean {
  if (!candidate) return false;
  const db = getDb();
  const row = db
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.key, "admin_password_hash"))
    .get();

  if (row?.value) {
    return verifyPassword(candidate, row.value);
  }

  const envPw = (process.env.ADMIN_PASSWORD ?? "").trim();
  if (envPw.length > 0) {
    const a = Buffer.from(candidate, "utf8");
    const b = Buffer.from(envPw, "utf8");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  return false;
}

export function setAdminPasswordHash(plainPassword: string): void {
  const db = getDb();
  const hash = hashPassword(plainPassword);
  const now = new Date().toISOString();
  db.insert(appSettings)
    .values({ key: "admin_password_hash", value: hash, updatedAt: now })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value: hash, updatedAt: now },
    })
    .run();
}
