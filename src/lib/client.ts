"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Fired when the server says the sign-in is no longer valid. */
export const SESSION_ENDED = "lf-session-ended";
/** Fired with `detail: boolean` after each request: true means live data, false means a saved copy or no answer. */
export const CONNECTION = "lf-connection";

const UNREACHABLE = "Cannot reach LedgerFlow. Check your connection to the server.";

function reportConnection(live: boolean): void {
  window.dispatchEvent(new CustomEvent(CONNECTION, { detail: live }));
}

/** Calls the API. Failures throw an Error whose message can be shown as it is. */
export async function api<T = unknown>(url: string, method = "GET", body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      cache: "no-store",
      ...(body === undefined
        ? {}
        : {
            headers: { "Content-Type": "application/json" },
            body: typeof body === "string" ? body : JSON.stringify(body),
          }),
    });
  } catch {
    reportConnection(false);
    throw new Error(method === "GET" ? UNREACHABLE : `${UNREACHABLE} Nothing was saved.`);
  }
  reportConnection(!res.headers.has("X-LedgerFlow-Saved-Copy"));
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (res.ok) return data;
  if (res.status === 401 && !url.startsWith("/api/auth/") && !url.startsWith("/api/admin/")) {
    window.dispatchEvent(new Event(SESSION_ENDED));
  }
  throw new Error(data.error || "Something went wrong. Please try again.");
}

/**
 * Loads `url` and reloads when it changes. Late answers for an earlier address are dropped, and
 * data from the previous address stays visible until the new data arrives.
 */
export function useApi<T>(url: string) {
  const [state, setState] = useState<{ url: string; data: T | null; error: string }>({ url, data: null, error: "" });
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const request = (latest.current += 1);
    try {
      const data = await api<T>(url);
      if (request === latest.current) setState({ url, data, error: "" });
    } catch (err) {
      if (request !== latest.current) return;
      const error = err instanceof Error ? err.message : UNREACHABLE;
      setState((prev) => ({ url, data: prev.url === url ? prev.data : null, error }));
    }
  }, [url]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data: state.data, error: state.error, reload };
}

// --- What this device remembers, so the app can open without the server ---

export interface SessionUser {
  id: string;
  username: string;
  displayName: string;
  theme: string;
  themeMode: string;
}

const USER_KEY = "lf_user";
const PENDING_SIGN_OUT_KEY = "lf_pending_sign_out";

export function rememberUser(user: SessionUser): void {
  try {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch {
    // Storage is full or blocked: the app still works, but not offline.
  }
}

export function recallUser(): SessionUser | null {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) ?? "null") as SessionUser | null;
  } catch {
    return null;
  }
}

/** Removes every saved copy of the user's data from this device. */
export async function forgetUser(): Promise<void> {
  try {
    localStorage.removeItem(USER_KEY);
    for (const key of await caches.keys()) if (key.startsWith("ledgerflow-api")) await caches.delete(key);
  } catch {
    // The Cache API does not exist on plain-HTTP addresses; nothing was saved there either.
  }
}

/** Signs out on the server. When it cannot be reached, remembers to finish the job later. */
export async function signOut(): Promise<boolean> {
  try {
    await api("/api/auth/logout", "POST");
    localStorage.removeItem(PENDING_SIGN_OUT_KEY);
    return true;
  } catch {
    localStorage.setItem(PENDING_SIGN_OUT_KEY, "1");
    return false;
  }
}

export async function finishPendingSignOut(): Promise<void> {
  if (localStorage.getItem(PENDING_SIGN_OUT_KEY)) await signOut();
}

/** Registers the service worker and hands it the files this first page load already fetched. */
export async function enableOffline(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  try {
    await navigator.serviceWorker.register("/sw.js");
    const { active } = await navigator.serviceWorker.ready;
    const urls = performance
      .getEntriesByType("resource")
      .map((entry) => entry.name)
      .filter((name) => name.startsWith(location.origin));
    active?.postMessage({ type: "save-for-offline", urls: [...new Set(urls)] });
  } catch {
    // Browsers allow this only on HTTPS or localhost. The app works without it, but not offline.
  }
}
