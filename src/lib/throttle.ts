import { ApiError } from "@/lib/route";

const FREE_ATTEMPTS = 8;
const BASE_LOCK_MS = 30_000;
const MAX_LOCK_MS = 15 * 60_000;
const FORGET_AFTER_MS = 60 * 60_000;
const MAX_KEYS = 5_000;

interface Entry {
  failures: number;
  lockedUntil: number;
  lastAt: number;
}

const store = globalThis as unknown as { lfLoginAttempts?: Map<string, Entry> };
const attempts = (store.lfLoginAttempts ??= new Map());

/** Fails with 429 while `key` is locked after repeated wrong passwords. */
export function assertNotThrottled(key: string): void {
  const entry = attempts.get(key);
  if (entry && entry.lockedUntil > Date.now()) {
    const seconds = Math.ceil((entry.lockedUntil - Date.now()) / 1000);
    const wait = seconds < 90 ? `${seconds} seconds` : `${Math.ceil(seconds / 60)} minutes`;
    throw new ApiError(429, `Too many wrong passwords. Try again in ${wait}.`);
  }
}

export function recordFailure(key: string): void {
  const now = Date.now();
  if (attempts.size >= MAX_KEYS) {
    for (const [k, e] of attempts) if (now - e.lastAt > FORGET_AFTER_MS) attempts.delete(k);
    if (attempts.size >= MAX_KEYS) attempts.delete(attempts.keys().next().value as string);
  }
  const previous = attempts.get(key);
  const failures = previous && now - previous.lastAt < FORGET_AFTER_MS ? previous.failures + 1 : 1;
  const lockMs = failures >= FREE_ATTEMPTS ? Math.min(MAX_LOCK_MS, BASE_LOCK_MS * 2 ** (failures - FREE_ATTEMPTS)) : 0;
  attempts.set(key, { failures, lockedUntil: now + lockMs, lastAt: now });
}

export function clearFailures(key: string): void {
  attempts.delete(key);
}
