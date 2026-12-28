"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ShieldCheck, UserPlus, KeyRound, Trash2, Lock, LogOut } from "lucide-react";
import { Modal } from "@/components/Modal";

interface BlindUserRow {
  id: string;
  username: string;
  displayName: string;
  isActive: boolean;
  isHouseholdMember: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

interface AdminConsoleViewProps {
  onClose?: () => void;
}

export function AdminConsoleView({ onClose }: AdminConsoleViewProps) {
  const [authenticated, setAuthenticated] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState<BlindUserRow[]>([]);

  const [createOpen, setCreateOpen] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [newDisplay, setNewDisplay] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newHousehold, setNewHousehold] = useState(true);

  const [resetUser, setResetUser] = useState<BlindUserRow | null>(null);
  const [resetPassword, setResetPassword] = useState("");

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/users", { cache: "no-store" });
      if (res.status === 401) {
        setAuthenticated(false);
        setUsers([]);
        return;
      }
      if (!res.ok) throw new Error("Failed to load users");
      const data = await res.json();
      setAuthenticated(true);
      setUsers(data.users ?? []);
    } catch {
      setError("Could not reach Admin API.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Invalid Admin password.");
      return;
    }
    setPassword("");
    await loadUsers();
  };

  const handleLogout = async () => {
    await fetch("/api/admin/logout", { method: "POST" });
    setAuthenticated(false);
    setUsers([]);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const res = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: newUsername,
        displayName: newDisplay,
        password: newPassword,
        isHouseholdMember: newHousehold,
      }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Failed to create user.");
      return;
    }
    setCreateOpen(false);
    setNewUsername("");
    setNewDisplay("");
    setNewPassword("");
    await loadUsers();
  };

  const toggleActive = async (u: BlindUserRow) => {
    await fetch(`/api/admin/users/${u.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !u.isActive }),
    });
    await loadUsers();
  };

  const toggleHousehold = async (u: BlindUserRow) => {
    await fetch(`/api/admin/users/${u.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isHouseholdMember: !u.isHouseholdMember }),
    });
    await loadUsers();
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetUser) return;
    setError("");
    const res = await fetch(`/api/admin/users/${resetUser.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ newPassword: resetPassword }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Password must be at least 8 characters.");
      return;
    }
    setResetUser(null);
    setResetPassword("");
  };

  const handleDelete = async (u: BlindUserRow) => {
    if (!window.confirm(`Delete account "${u.username}" and all of its stored data?`)) return;
    await fetch(`/api/admin/users/${u.id}`, { method: "DELETE" });
    await loadUsers();
  };

  if (loading) {
    return <div className="p-6 text-center text-sm text-text-muted">Checking Admin session...</div>;
  }

  if (!authenticated) {
    return (
      <div className="mx-auto max-w-md space-y-4">
        <div className="lf-card p-6">
          <div className="mb-4 flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface-2 text-accent">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-text">Blind Admin Console</h2>
              <p className="text-xs text-text-muted">
                User management only — zero access to financial or timesheet data.
              </p>
            </div>
          </div>
          {error && (
            <p className="mb-3 rounded-lg bg-negative-soft px-3 py-2 text-xs text-negative">{error}</p>
          )}
          <form onSubmit={handleLogin} className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-text-muted">Admin Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="lf-input"
                placeholder="Enter separate Admin password"
              />
            </div>
            <div className="flex items-center gap-2">
              <button type="submit" className="lf-btn-primary flex-1">
                Unlock Admin Console
              </button>
              {onClose && (
                <button type="button" onClick={onClose} className="lf-btn-secondary">
                  Back
                </button>
              )}
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-positive-soft text-positive">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-text">Blind Admin Console</h2>
            <p className="text-xs text-text-muted">
              Account lifecycle only. No debts, balances, transactions, or timesheets are exposed here.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setCreateOpen(true)} className="lf-btn-primary inline-flex items-center gap-1.5">
            <UserPlus className="h-4 w-4" />
            Add User
          </button>
          <button type="button" onClick={handleLogout} className="lf-btn-secondary inline-flex items-center gap-1.5">
            <LogOut className="h-4 w-4" />
            Lock
          </button>
        </div>
      </div>

      {error && (
        <p className="rounded-lg bg-negative-soft px-3 py-2 text-xs text-negative">{error}</p>
      )}

      <div className="lf-card overflow-x-auto">
        <table className="w-full min-w-[600px] text-left text-sm">
          <thead className="border-b border-border bg-surface-2 text-xs uppercase tracking-wide text-text-muted">
            <tr>
              <th className="px-4 py-3 font-medium">User</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium">Household</th>
              <th className="px-4 py-3 font-medium">Last Sign-In</th>
              <th className="px-4 py-3 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {users.map((u) => (
              <tr key={u.id} className="hover:bg-surface-2/50">
                <td className="px-4 py-3">
                  <p className="font-medium text-text">{u.displayName}</p>
                  <p className="text-xs text-text-muted">@{u.username}</p>
                </td>
                <td className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => toggleActive(u)}
                    className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      u.isActive
                        ? "bg-positive-soft text-positive"
                        : "bg-negative-soft text-negative"
                    }`}
                  >
                    {u.isActive ? "Active" : "Disabled"}
                  </button>
                </td>
                <td className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => toggleHousehold(u)}
                    className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      u.isHouseholdMember
                        ? "bg-info-soft text-info"
                        : "bg-surface-3 text-text-muted"
                    }`}
                  >
                    {u.isHouseholdMember ? "Included" : "Excluded"}
                  </button>
                </td>
                <td className="px-4 py-3 text-xs text-text-muted tabular-nums">
                  {u.lastLoginAt ? u.lastLoginAt.slice(0, 10) : "Never"}
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setResetUser(u)}
                      className="rounded-lg p-1.5 text-text-muted hover:bg-surface-2 hover:text-text"
                      title="Reset password"
                    >
                      <KeyRound className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(u)}
                      className="rounded-lg p-1.5 text-negative hover:bg-negative-soft"
                      title="Delete user"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Account">
        <form onSubmit={handleCreate} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-text-muted">Username</label>
            <input
              required
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              className="lf-input"
              placeholder="e.g. alex"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-text-muted">Display Name</label>
            <input
              required
              value={newDisplay}
              onChange={(e) => setNewDisplay(e.target.value)}
              className="lf-input"
              placeholder="Alex"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-text-muted">Password (min 8 chars)</label>
            <input
              required
              type="password"
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="lf-input"
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-text">
            <input
              type="checkbox"
              checked={newHousehold}
              onChange={(e) => setNewHousehold(e.target.checked)}
              className="rounded border-border"
            />
            Include in read-only Household Financials (never shares timesheets)
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="lf-btn-secondary">
              Cancel
            </button>
            <button type="submit" className="lf-btn-primary">
              Create User
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(resetUser)}
        onClose={() => setResetUser(null)}
        title={`Reset Password — @${resetUser?.username ?? ""}`}
      >
        <form onSubmit={handleReset} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-text-muted">New Password (min 8 chars)</label>
            <input
              required
              type="password"
              minLength={8}
              value={resetPassword}
              onChange={(e) => setResetPassword(e.target.value)}
              className="lf-input"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setResetUser(null)} className="lf-btn-secondary">
              Cancel
            </button>
            <button type="submit" className="lf-btn-primary">
              Save Password
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
