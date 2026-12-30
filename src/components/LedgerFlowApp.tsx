"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Home, Clock, Wallet, Menu, Settings, HelpCircle, Shield, LogOut, WifiOff, TrendingUp } from "lucide-react";
import { HomeView } from "@/components/HomeView";
import { TimesheetView } from "@/components/TimesheetView";
import { FinancialView } from "@/components/FinancialView";
import { SettingsView } from "@/components/SettingsView";
import { HelpGuideView } from "@/components/HelpGuideView";
import { AdminConsoleView } from "@/components/AdminConsoleView";
import { Modal } from "@/components/Modal";
import { ErrorNote, Field } from "@/components/ui";
import {
  api,
  CONNECTION,
  enableOffline,
  finishPendingSignOut,
  forgetUser,
  recallUser,
  rememberUser,
  SESSION_ENDED,
  signOut,
  type SessionUser,
} from "@/lib/client";
import { sanitizeTheme, sanitizeThemeMode, type ThemeId, type ThemeMode } from "@/lib/themes";

type ActiveSection = "home" | "timesheet" | "financial" | "settings" | "help" | "admin";

const SECTIONS: Array<{
  id: ActiveSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  main: boolean;
}> = [
  { id: "home", label: "Home", icon: Home, main: true },
  { id: "timesheet", label: "Timesheet", icon: Clock, main: true },
  { id: "financial", label: "Financial", icon: Wallet, main: true },
  { id: "settings", label: "Settings", icon: Settings, main: false },
  { id: "help", label: "Help & Guide", icon: HelpCircle, main: false },
  { id: "admin", label: "Admin Console", icon: Shield, main: false },
];
const MAIN_SECTIONS = SECTIONS.filter((s) => s.main);
const MORE_SECTIONS = SECTIONS.filter((s) => !s.main);

const RECHECK_MS = 20_000;

function sectionFromHash(): ActiveSection {
  const id = window.location.hash.slice(1);
  return SECTIONS.find((s) => s.id === id)?.id ?? "home";
}

export function LedgerFlowApp() {
  const [initializing, setInitializing] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [showAdminLogin, setShowAdminLogin] = useState(false);

  const [theme, setTheme] = useState<ThemeId>("financial");
  const [themeMode, setThemeMode] = useState<ThemeMode>("dark");

  const [active, setActive] = useState<ActiveSection>("home");
  const [moreOpen, setMoreOpen] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  // Sign-in and first-run setup forms
  const [loginUsername, setLoginUsername] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [setupUsername, setSetupUsername] = useState("");
  const [setupDisplayName, setSetupDisplayName] = useState("");
  const [setupPassword, setSetupPassword] = useState("");
  const [setupAdminPassword, setSetupAdminPassword] = useState("");
  const [setupDemoData, setSetupDemoData] = useState(true);

  const applyTheme = useCallback((nextTheme: ThemeId, nextMode: ThemeMode) => {
    setTheme(nextTheme);
    setThemeMode(nextMode);
    document.documentElement.setAttribute("data-theme", nextTheme);
    document.documentElement.setAttribute("data-mode", nextMode);
    try {
      localStorage.setItem("lf_theme", nextTheme);
      localStorage.setItem("lf_theme_mode", nextMode);
    } catch {
      // Storage is full or blocked; the theme still applies until the page closes.
    }
  }, []);

  const showUser = useCallback(
    (next: SessionUser) => {
      setUser(next);
      rememberUser(next);
      applyTheme(sanitizeTheme(next.theme), sanitizeThemeMode(next.themeMode));
    },
    [applyTheme]
  );

  const checkStatus = useCallback(async () => {
    try {
      await finishPendingSignOut();
      const data = await api<{ needsSetup: boolean; user: SessionUser | null }>("/api/auth/status");
      setNeedsSetup(data.needsSetup);
      if (data.user) showUser(data.user);
      else {
        setUser(null);
        await forgetUser();
      }
    } catch {
      // Server unreachable: open with what this device saved for the last signed-in user.
      setIsOffline(true);
      const saved = recallUser();
      if (saved) setUser(saved);
    } finally {
      setInitializing(false);
    }
  }, [showUser]);

  useEffect(() => {
    setActive(sectionFromHash());
    void checkStatus();
    void enableOffline();
  }, [checkStatus]);

  useEffect(() => {
    const onHash = () => setActive(sectionFromHash());
    const onConnection = (e: Event) => setIsOffline(!(e as CustomEvent<boolean>).detail);
    const onOffline = () => setIsOffline(true);
    const onSessionEnded = () => {
      setUser(null);
      setMoreOpen(false);
      setAuthError("Your session has ended. Please sign in again.");
      void forgetUser();
    };
    window.addEventListener("hashchange", onHash);
    window.addEventListener(CONNECTION, onConnection);
    window.addEventListener("offline", onOffline);
    window.addEventListener(SESSION_ENDED, onSessionEnded);
    return () => {
      window.removeEventListener("hashchange", onHash);
      window.removeEventListener(CONNECTION, onConnection);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener(SESSION_ENDED, onSessionEnded);
    };
  }, []);

  // While offline, look for the server now and then. Once it is back, show live data again,
  // unless a form is open and would lose what was typed.
  useEffect(() => {
    if (!isOffline) return;
    const recheck = async () => {
      const reachable = await fetch("/api/health", { cache: "no-store" }).then(
        (r) => r.ok,
        () => false
      );
      if (!reachable) return;
      setIsOffline(false);
      await checkStatus();
      if (!document.querySelector("[role=dialog]")) setRefreshKey((k) => k + 1);
    };
    const timer = setInterval(recheck, RECHECK_MS);
    window.addEventListener("online", recheck);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", recheck);
    };
  }, [isOffline, checkStatus]);

  const navigate = (target: ActiveSection) => {
    // The address changes too, so the phone's Back button moves between screens instead of leaving.
    if (sectionFromHash() !== target) window.location.hash = target;
    setActive(target);
    setMoreOpen(false);
  };

  const submitAuth = async (url: string, body: unknown) => {
    if (submitting) return;
    setSubmitting(true);
    setAuthError("");
    try {
      const data = await api<{ user: SessionUser }>(url, "POST", body);
      await forgetUser(); // whoever used this device before must not leak into this account
      setNeedsSetup(false);
      setLoginPassword("");
      setSetupPassword("");
      setSetupAdminPassword("");
      navigate("home");
      showUser(data.user);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Sign in failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    void submitAuth("/api/auth/login", { username: loginUsername, password: loginPassword });
  };

  const handleSetup = (e: React.FormEvent) => {
    e.preventDefault();
    void submitAuth("/api/auth/setup", {
      username: setupUsername,
      displayName: setupDisplayName,
      password: setupPassword,
      adminPassword: setupAdminPassword,
      loadDemoData: setupDemoData,
    });
  };

  const handleLogout = async () => {
    const signedOut = await signOut();
    setUser(null);
    navigate("home");
    await forgetUser();
    setAuthError(
      signedOut
        ? ""
        : "Saved data was removed from this device. The server could not be reached, so sign-out finishes the next time you connect."
    );
  };

  if (initializing) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg text-sm text-text-muted">
        Loading LedgerFlow...
      </div>
    );
  }

  // ================= FIRST-RUN SETUP WIZARD =================
  if (needsSetup) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg p-4">
        <div className="lf-card w-full max-w-md p-6 shadow-xl">
          <div className="mb-5 flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-accent-text">
              <TrendingUp className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-text">Welcome to LedgerFlow</h1>
              <p className="text-xs text-text-muted">First-run setup — no default passwords.</p>
            </div>
          </div>

          <ErrorNote>{authError}</ErrorNote>

          <form onSubmit={handleSetup} className="space-y-3">
            <Field label="Your Username">
              <input
                required
                value={setupUsername}
                onChange={(e) => setSetupUsername(e.target.value)}
                className="lf-input"
                placeholder="alex"
                autoCapitalize="none"
                autoComplete="username"
              />
            </Field>
            <Field label="Display Name">
              <input
                required
                value={setupDisplayName}
                onChange={(e) => setSetupDisplayName(e.target.value)}
                className="lf-input"
                placeholder="Alex"
              />
            </Field>
            <Field label="User Password (min 8 characters)">
              <input
                required
                type="password"
                autoComplete="new-password"
                minLength={8}
                value={setupPassword}
                onChange={(e) => setSetupPassword(e.target.value)}
                className="lf-input"
              />
            </Field>
            <Field label="Separate Blind Admin Password (min 8 characters)">
              <input
                required
                type="password"
                autoComplete="new-password"
                minLength={8}
                value={setupAdminPassword}
                onChange={(e) => setSetupAdminPassword(e.target.value)}
                className="lf-input"
              />
            </Field>
            <label className="flex items-center gap-2 pt-1 text-xs text-text">
              <input type="checkbox" checked={setupDemoData} onChange={(e) => setSetupDemoData(e.target.checked)} />
              Seed sample demo debts, transactions &amp; timesheet entries
            </label>
            <button type="submit" disabled={submitting} className="lf-btn-primary w-full py-2.5">
              Initialize LedgerFlow
            </button>
          </form>
        </div>
      </div>
    );
  }

  // ================= LOGIN / ADMIN LOGIN SCREEN =================
  if (!user) {
    if (showAdminLogin) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-bg p-4">
          <div className="w-full max-w-2xl">
            <AdminConsoleView onClose={() => setShowAdminLogin(false)} />
          </div>
        </div>
      );
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-bg p-4">
        <div className="lf-card w-full max-w-sm p-6 shadow-xl">
          <div className="mb-5 flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-accent-text">
              <TrendingUp className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-text">LedgerFlow</h1>
              <p className="text-xs text-text-muted">Private household finance &amp; timesheet</p>
            </div>
          </div>

          <ErrorNote>{authError}</ErrorNote>

          <form onSubmit={handleLogin} className="space-y-3">
            <Field label="Username">
              <input
                required
                autoComplete="username"
                autoCapitalize="none"
                value={loginUsername}
                onChange={(e) => setLoginUsername(e.target.value)}
                className="lf-input"
                placeholder="username"
              />
            </Field>
            <Field label="Password">
              <input
                required
                type="password"
                autoComplete="current-password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                className="lf-input"
                placeholder="••••••••"
              />
            </Field>
            <button type="submit" disabled={submitting} className="lf-btn-primary w-full py-2.5">
              Sign In
            </button>
          </form>

          <div className="mt-5 border-t border-border pt-3 text-center">
            <button
              type="button"
              onClick={() => setShowAdminLogin(true)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-text-muted hover:text-accent"
            >
              <Shield className="h-3.5 w-3.5" />
              Admin Console
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ================= AUTHENTICATED SHELL =================
  const railButton = ({ id, label, icon: Icon }: (typeof SECTIONS)[number]) => (
    <button
      key={id}
      type="button"
      aria-current={active === id ? "page" : undefined}
      onClick={() => navigate(id)}
      className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
        active === id ? "bg-accent text-accent-text" : "text-text-muted hover:bg-surface-2 hover:text-text"
      }`}
    >
      <Icon className="h-4 w-4" />
      {label}
    </button>
  );

  return (
    <div className="safe-top safe-sides min-h-screen bg-bg text-text min-[960px]:flex">
      {isOffline && (
        <div
          role="status"
          className="safe-top fixed inset-x-0 top-0 z-40 border-b border-border bg-surface-3 text-xs font-semibold text-text"
        >
          <p className="flex items-center justify-center gap-2 px-3 py-1.5">
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            Offline — showing the last saved copy. Changes need a connection to your server.
          </p>
        </div>
      )}

      {/* Desktop Left Sidebar Rail (>= 960px) */}
      <aside className="hidden min-[960px]:sticky min-[960px]:top-0 min-[960px]:flex min-[960px]:h-screen min-[960px]:w-60 min-[960px]:shrink-0 min-[960px]:flex-col min-[960px]:border-r min-[960px]:border-border min-[960px]:bg-surface">
        <div className="flex items-center gap-2.5 border-b border-border px-4 py-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-accent-text">
            <TrendingUp className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-text">LedgerFlow</p>
            <p className="truncate text-[11px] text-text-muted">{user.displayName}</p>
          </div>
        </div>

        <nav aria-label="Main" className="flex-1 space-y-1 overflow-y-auto p-3">
          {MAIN_SECTIONS.map(railButton)}
          <div className="my-3 border-t border-border" />
          {MORE_SECTIONS.map(railButton)}
        </nav>

        <div className="border-t border-border p-3">
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-text-muted transition hover:bg-negative-soft hover:text-negative"
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </button>
        </div>
      </aside>

      <main
        className={`min-w-0 flex-1 px-4 pb-24 min-[960px]:px-8 min-[960px]:pb-10 ${
          isOffline ? "pt-14" : "pt-5 min-[960px]:pt-7"
        }`}
      >
        <div key={refreshKey} className="mx-auto max-w-6xl">
          {active === "home" && <HomeView onJumpToTimesheet={() => navigate("timesheet")} />}
          {active === "timesheet" && <TimesheetView />}
          {active === "financial" && <FinancialView />}
          {active === "settings" && (
            <SettingsView
              theme={theme}
              themeMode={themeMode}
              onThemeChange={(nextTheme, nextMode) => {
                applyTheme(nextTheme, nextMode);
                rememberUser({ ...user, theme: nextTheme, themeMode: nextMode });
              }}
              onDisplayNameChange={(displayName) => {
                const next = { ...user, displayName, theme, themeMode };
                setUser(next);
                rememberUser(next);
              }}
            />
          )}
          {active === "help" && <HelpGuideView />}
          {active === "admin" && <AdminConsoleView />}
        </div>
      </main>

      {/* Mobile Compact Bottom Navigation Bar (< 960px) */}
      <nav
        aria-label="Main"
        className="safe-bottom safe-sides fixed bottom-0 left-0 right-0 z-30 border-t border-border bg-surface min-[960px]:hidden"
      >
        <div className="grid grid-cols-4 gap-1 px-2 pt-1.5">
          {MAIN_SECTIONS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-current={active === id ? "page" : undefined}
              onClick={() => navigate(id)}
              className={`flex flex-col items-center justify-center rounded-lg py-1.5 text-[11px] font-medium transition ${
                active === id ? "text-accent" : "text-text-muted"
              }`}
            >
              <Icon className="h-5 w-5" />
              <span className="mt-0.5 truncate">{label}</span>
            </button>
          ))}
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => setMoreOpen(true)}
            className={`flex flex-col items-center justify-center rounded-lg py-1.5 text-[11px] font-medium transition ${
              MORE_SECTIONS.some((s) => s.id === active) ? "text-accent" : "text-text-muted"
            }`}
          >
            <Menu className="h-5 w-5" />
            <span className="mt-0.5 truncate">More</span>
          </button>
        </div>
      </nav>

      <Modal open={moreOpen} onClose={() => setMoreOpen(false)} title={user.displayName} subtitle={`@${user.username}`}>
        <div className="space-y-1">
          {MORE_SECTIONS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => navigate(id)}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-text hover:bg-surface-2"
            >
              <Icon className="h-4 w-4 text-accent" />
              {label}
            </button>
          ))}
          <div className="my-2 border-t border-border" />
          <button
            type="button"
            onClick={() => {
              setMoreOpen(false);
              void handleLogout();
            }}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-negative hover:bg-negative-soft"
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </button>
        </div>
      </Modal>
    </div>
  );
}
