"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ShieldCheck, UserPlus, KeyRound, Trash2, Lock, LogOut } from "lucide-react";
import { Modal } from "@/components/Modal";
import { ErrorNote, Field, useSave } from "@/components/ui";
import { api } from "@/lib/client";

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

  const { notice, busy, save } = useSave();

  const loadUsers = useCallback(async () => {
    try {
      const { adminAuthenticated } = await api<{ adminAuthenticated: boolean }>("/api/auth/status");
      setAuthenticated(adminAuthenticated);
      if (adminAuthenticated) setUsers((await api<{ users: BlindUserRow[] }>("/api/admin/users")).users);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load users.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      await api("/api/admin/login", "POST", { password });
      setPassword("");
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign in failed.");
    }
  };

  const handleLogout = () =>
    save(async () => {
      await api("/api/admin/logout", "POST");
      setAuthenticated(false);
      setUsers([]);
      return "Admin Console locked.";
    });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await save(async () => {
      await api("/api/admin/users", "POST", {
        username: newUsername,
        displayName: newDisplay,
        password: newPassword,
        isHouseholdMember: newHousehold,
      });
      await loadUsers();
      return "Account created.";
    });
    if (!ok) return;
    setCreateOpen(false);
    setNewUsername("");
    setNewDisplay("");
    setNewPassword("");
  };

  const updateUser = (u: BlindUserRow, changes: Record<string, unknown>, done: string) =>
    save(async () => {
      await api(`/api/admin/users/${u.id}`, "PATCH", changes);
      await loadUsers();
      return done;
    });

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetUser) return;
    if (
      await updateUser(resetUser, { newPassword: resetPassword }, "Password saved. They are signed out everywhere.")
    ) {
      setResetUser(null);
      setResetPassword("");
    }
  };

  const handleDelete = (u: BlindUserRow) => {
    if (!window.confirm(`Delete account "${u.username}" and all of its stored data?`)) return;
    void save(async () => {
      await api(`/api/admin/users/${u.id}`, "DELETE");
      await loadUsers();
      return "Account deleted.";
    });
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
          <ErrorNote>{error}</ErrorNote>
          <form onSubmit={handleLogin} className="space-y-3">
            <Field label="Admin Password">
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="lf-input"
                placeholder="Enter separate Admin password"
              />
            </Field>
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
      {notice}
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
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="lf-btn-primary inline-flex items-center gap-1.5"
          >
            <UserPlus className="h-4 w-4" />
            Add User
          </button>
          <button type="button" onClick={handleLogout} className="lf-btn-secondary inline-flex items-center gap-1.5">
            <LogOut className="h-4 w-4" />
            Lock
          </button>
        </div>
      </div>

      <ErrorNote>{error}</ErrorNote>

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
                    disabled={busy}
                    aria-label={`Sign-in for ${u.username}: ${u.isActive ? "active" : "disabled"}. Change`}
                    onClick={() =>
                      updateUser(u, { isActive: !u.isActive }, u.isActive ? "Account disabled." : "Account enabled.")
                    }
                    className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                      u.isActive ? "bg-positive-soft text-positive" : "bg-negative-soft text-negative"
                    }`}
                  >
                    {u.isActive ? "Active" : "Disabled"}
                  </button>
                </td>
                <td className="px-4 py-3">
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Household view for ${u.username}: ${u.isHouseholdMember ? "included" : "excluded"}. Change`}
                    onClick={() =>
                      updateUser(
                        u,
                        { isHouseholdMember: !u.isHouseholdMember },
                        u.isHouseholdMember ? "Removed from the household." : "Added to the household."
                      )
                    }
                    className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                      u.isHouseholdMember ? "bg-info-soft text-info" : "bg-surface-3 text-text-muted"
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
                      aria-label={`Reset password for ${u.username}`}
                    >
                      <KeyRound className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(u)}
                      className="rounded-lg p-1.5 text-negative hover:bg-negative-soft"
                      title="Delete user"
                      aria-label={`Delete ${u.username}`}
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
          <Field label="Username">
            <input
              required
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              className="lf-input"
              placeholder="e.g. alex"
            />
          </Field>
          <Field label="Display Name">
            <input
              required
              value={newDisplay}
              onChange={(e) => setNewDisplay(e.target.value)}
              className="lf-input"
              placeholder="Alex"
            />
          </Field>
          <Field label="Password (min 8 chars)">
            <input
              required
              type="password"
              autoComplete="new-password"
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="lf-input"
            />
          </Field>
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
            <button type="submit" disabled={busy} className="lf-btn-primary">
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
          <Field label="New Password (min 8 chars)">
            <input
              required
              type="password"
              autoComplete="new-password"
              minLength={8}
              value={resetPassword}
              onChange={(e) => setResetPassword(e.target.value)}
              className="lf-input"
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setResetUser(null)} className="lf-btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="lf-btn-primary">
              Save Password
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
