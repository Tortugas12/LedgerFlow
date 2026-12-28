"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Home,
  Clock,
  Wallet,
  Menu,
  Settings,
  HelpCircle,
  Shield,
  LogOut,
  WifiOff,
  X,
  TrendingUp,
} from "lucide-react";
import { HomeView } from "@/components/HomeView";
import { TimesheetView } from "@/components/TimesheetView";
import { FinancialView } from "@/components/FinancialView";
import { SettingsView } from "@/components/SettingsView";
import { HelpGuideView } from "@/components/HelpGuideView";
import { AdminConsoleView } from "@/components/AdminConsoleView";
import { sanitizeTheme, sanitizeThemeMode, type ThemeId, type ThemeMode } from "@/lib/themes";

interface SessionUser {
  id: string;
  username: string;
  displayName: string;
  theme: string;
  themeMode: string;
}

type ActiveSection = "home" | "timesheet" | "financial" | "settings" | "help" | "admin";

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

  // Login form state
  const [loginUsername, setLoginUsername] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [authError, setAuthError] = useState("");

  // First-run Setup Wizard state
  const [setupUsername, setSetupUsername] = useState("");
  const [setupDisplayName, setSetupDisplayName] = useState("");
  const [setupPassword, setSetupPassword] = useState("");
  const [setupAdminPassword, setSetupAdminPassword] = useState("");
  const [setupDemoData, setSetupDemoData] = useState(true);

  const applyTheme = useCallback((nextTheme: ThemeId, nextMode: ThemeMode) => {
    setTheme(nextTheme);
    setThemeMode(nextMode);
    if (typeof document !== "undefined") {
      document.documentElement.setAttribute("data-theme", nextTheme);
      document.documentElement.setAttribute("data-mode", nextMode);
    }
    try {
      localStorage.setItem("lf_theme", nextTheme);
      localStorage.setItem("lf_theme_mode", nextMode);
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const checkStatus = useCallback(async () => {
    setInitializing(true);
    try {
      const res = await fetch("/api/auth/status", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setNeedsSetup(Boolean(data.needsSetup));
        if (data.user) {
          setUser(data.user);
          applyTheme(sanitizeTheme(data.user.theme), sanitizeThemeMode(data.user.themeMode));
        } else {
          setUser(null);
        }
      }
    } catch {
      setIsOffline(true);
    } finally {
      setInitializing(false);
    }
  }, [applyTheme]);

  useEffect(() => {
    checkStatus();
  }, [checkStatus]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setIsOffline(!navigator.onLine);
    const goOnline = () => setIsOffline(false);
    const goOffline = () => setIsOffline(true);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // non-fatal if SW registration fails in dev HTTP
      });
    }
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError("");
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: loginUsername, password: loginPassword }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setAuthError(data.error || "Sign in failed.");
      return;
    }
    setUser(data.user);
    setLoginPassword("");
    applyTheme(sanitizeTheme(data.user.theme), sanitizeThemeMode(data.user.themeMode));
    setActive("home");
  };

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError("");
    const res = await fetch("/api/auth/setup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: setupUsername,
        displayName: setupDisplayName,
        password: setupPassword,
        adminPassword: setupAdminPassword,
        loadDemoData: setupDemoData,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setAuthError(data.error || "Setup failed.");
      return;
    }
    setNeedsSetup(false);
    setUser(data.user);
    applyTheme(sanitizeTheme(data.user.theme), sanitizeThemeMode(data.user.themeMode));
    setActive("home");
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    setMoreOpen(false);
    setActive("home");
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

          {authError && (
            <p className="mb-3 rounded-lg bg-negative-soft px-3 py-2 text-xs text-negative">{authError}</p>
          )}

          <form onSubmit={handleSetup} className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-text-muted">Your Username</label>
              <input
                required
                value={setupUsername}
                onChange={(e) => setSetupUsername(e.target.value)}
                className="lf-input"
                placeholder="rob"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-text-muted">Display Name</label>
              <input
                required
                value={setupDisplayName}
                onChange={(e) => setSetupDisplayName(e.target.value)}
                className="lf-input"
                placeholder="Rob"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-text-muted">
                User Password (min 8 characters)
              </label>
              <input
                required
                type="password"
                minLength={8}
                value={setupPassword}
                onChange={(e) => setSetupPassword(e.target.value)}
                className="lf-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-text-muted">
                Separate Blind Admin Password (min 8 characters)
              </label>
              <input
                required
                type="password"
                minLength={8}
                value={setupAdminPassword}
                onChange={(e) => setSetupAdminPassword(e.target.value)}
                className="lf-input"
              />
            </div>
            <label className="flex items-center gap-2 pt-1 text-xs text-text">
              <input
                type="checkbox"
                checked={setupDemoData}
                onChange={(e) => setSetupDemoData(e.target.checked)}
              />
              Seed sample demo debts, transactions &amp; timesheet entries
            </label>
            <button type="submit" className="lf-btn-primary w-full py-2.5">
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

          {authError && (
            <p className="mb-3 rounded-lg bg-negative-soft px-3 py-2 text-xs text-negative">{authError}</p>
          )}

          <form onSubmit={handleLogin} className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-text-muted">Username</label>
              <input
                required
                autoComplete="username"
                value={loginUsername}
                onChange={(e) => setLoginUsername(e.target.value)}
                className="lf-input"
                placeholder="username"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-text-muted">Password</label>
              <input
                required
                type="password"
                autoComplete="current-password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                className="lf-input"
                placeholder="••••••••"
              />
            </div>
            <button type="submit" className="lf-btn-primary w-full py-2.5">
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
  const mainTabs: Array<{ id: ActiveSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: "home", label: "Home", icon: Home },
    { id: "timesheet", label: "Timesheet", icon: Clock },
    { id: "financial", label: "Financial", icon: Wallet },
  ];

  const navigate = (target: ActiveSection) => {
    setActive(target);
    setMoreOpen(false);
  };

  return (
    <div className="min-h-screen bg-bg text-text min-[960px]:flex">
      {/* Offline Banner */}
      {isOffline && (
        <div className="fixed left-0 right-0 top-0 z-50 flex items-center justify-center gap-2 bg-warning px-3 py-1.5 text-xs font-semibold text-black">
          <WifiOff className="h-3.5 w-3.5" />
          Offline — showing cached read-only snapshots. Edits require Tailscale access.
        </div>
      )}

      {/* Desktop Left Sidebar Rail (>= 960px) */}
      <aside className="hidden min-[960px]:flex min-[960px]:w-60 min-[960px]:flex-col min-[960px]:border-r min-[960px]:border-border min-[960px]:bg-surface min-[960px]:sticky min-[960px]:top-0 min-[960px]:h-screen">
        <div className="flex items-center gap-2.5 border-b border-border px-4 py-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-accent-text">
            <TrendingUp className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-text">LedgerFlow</p>
            <p className="truncate text-[11px] text-text-muted">{user.displayName}</p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {mainTabs.map((tab) => {
            const Icon = tab.icon;
            const isCurrent = active === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => navigate(tab.id)}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
                  isCurrent
                    ? "bg-accent text-accent-text"
                    : "text-text-muted hover:bg-surface-2 hover:text-text"
                }`}
              >
                <Icon className="h-4 w-4" />
                {tab.label}
              </button>
            );
          })}

          <div className="my-3 border-t border-border" />

          <button
            type="button"
            onClick={() => navigate("settings")}
            className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
              active === "settings"
                ? "bg-accent text-accent-text"
                : "text-text-muted hover:bg-surface-2 hover:text-text"
            }`}
          >
            <Settings className="h-4 w-4" />
            Settings
          </button>
          <button
            type="button"
            onClick={() => navigate("help")}
            className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
              active === "help"
                ? "bg-accent text-accent-text"
                : "text-text-muted hover:bg-surface-2 hover:text-text"
            }`}
          >
            <HelpCircle className="h-4 w-4" />
            Help &amp; Guide
          </button>
          <button
            type="button"
            onClick={() => navigate("admin")}
            className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
              active === "admin"
                ? "bg-accent text-accent-text"
                : "text-text-muted hover:bg-surface-2 hover:text-text"
            }`}
          >
            <Shield className="h-4 w-4" />
            Admin Console
          </button>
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

      {/* Main Content */}
      <main
        className={`flex-1 px-4 pb-24 pt-5 min-[960px]:px-8 min-[960px]:pb-10 min-[960px]:pt-7 ${
          isOffline ? "pt-12" : ""
        }`}
      >
        <div className="mx-auto max-w-6xl">
          {active === "home" && (
            <HomeView onJumpToTimesheet={() => navigate("timesheet")} />
          )}
          {active === "timesheet" && <TimesheetView />}
          {active === "financial" && <FinancialView />}
          {active === "settings" && (
            <SettingsView
              theme={theme}
              themeMode={themeMode}
              onThemeChange={applyTheme}
            />
          )}
          {active === "help" && <HelpGuideView />}
          {active === "admin" && <AdminConsoleView />}
        </div>
      </main>

      {/* Mobile Compact Bottom Navigation Bar (< 960px) */}
      <nav className="safe-bottom fixed bottom-0 left-0 right-0 z-40 border-t border-border bg-surface/95 backdrop-blur min-[960px]:hidden">
        <div className="grid grid-cols-4 gap-1 px-2 pt-1.5">
          {mainTabs.map((tab) => {
            const Icon = tab.icon;
            const isCurrent = active === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => navigate(tab.id)}
                className={`flex flex-col items-center justify-center rounded-lg py-1.5 text-[11px] font-medium transition ${
                  isCurrent ? "text-accent" : "text-text-muted"
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className="mt-0.5 truncate">{tab.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className={`flex flex-col items-center justify-center rounded-lg py-1.5 text-[11px] font-medium transition ${
              active === "settings" || active === "help" || active === "admin"
                ? "text-accent"
                : "text-text-muted"
            }`}
          >
            <Menu className="h-5 w-5" />
            <span className="mt-0.5 truncate">More</span>
          </button>
        </div>
      </nav>

      {/* Mobile More / Menu Drawer */}
      {moreOpen && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/60 min-[960px]:hidden" onClick={() => setMoreOpen(false)}>
          <div
            className="safe-bottom w-full rounded-t-2xl border-t border-border bg-surface p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between border-b border-border pb-2.5">
              <div>
                <p className="text-sm font-bold text-text">{user.displayName}</p>
                <p className="text-xs text-text-muted">@{user.username}</p>
              </div>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="rounded-lg p-1.5 text-text-muted hover:bg-surface-2"
                aria-label="Close menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => navigate("settings")}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-text hover:bg-surface-2"
              >
                <Settings className="h-4 w-4 text-accent" />
                Settings
              </button>
              <button
                type="button"
                onClick={() => navigate("help")}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-text hover:bg-surface-2"
              >
                <HelpCircle className="h-4 w-4 text-info" />
                Help &amp; Guide
              </button>
              <button
                type="button"
                onClick={() => navigate("admin")}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-text hover:bg-surface-2"
              >
                <Shield className="h-4 w-4 text-warning" />
                Admin Console
              </button>
              <div className="my-2 border-t border-border" />
              <button
                type="button"
                onClick={handleLogout}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-negative hover:bg-negative-soft"
              >
                <LogOut className="h-4 w-4" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
