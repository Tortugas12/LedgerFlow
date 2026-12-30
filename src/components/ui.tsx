"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

/** A label tied to its input, so tapping the label works and screen readers announce it. */
export function Field({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactElement<{ id?: string }>;
}) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-text-muted">
        {label}
      </label>
      {React.cloneElement(children, { id })}
    </div>
  );
}

interface SegmentOption<T extends string> {
  id: T;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
}

/** A row of buttons where exactly one is on. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  className = "",
}: {
  label: string;
  options: Array<SegmentOption<T>>;
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={`inline-flex max-w-full flex-wrap rounded-lg border border-border bg-surface p-0.5 ${className}`}
    >
      {options.map(({ id, label: text, icon: Icon }) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold capitalize transition ${
            value === id ? "bg-accent text-accent-text" : "text-text-muted hover:text-text"
          }`}
        >
          {Icon && <Icon className="h-3.5 w-3.5" />}
          {text}
        </button>
      ))}
    </div>
  );
}

/** Shown in place of a screen that is still loading or could not load. */
export function LoadState({ error, onRetry }: { error: string; onRetry: () => void }) {
  if (!error) {
    return (
      <div role="status" className="lf-card p-8 text-center text-sm text-text-muted">
        Loading...
      </div>
    );
  }
  return (
    <div role="alert" className="lf-card space-y-3 p-8 text-center text-sm text-text">
      <p>{error}</p>
      <button type="button" onClick={onRetry} className="lf-btn-secondary">
        Try again
      </button>
    </div>
  );
}

export function ErrorNote({ children }: { children: string }) {
  if (!children) return null;
  return (
    <p role="alert" className="mb-3 rounded-lg bg-negative-soft px-3 py-2 text-xs text-negative">
      {children}
    </p>
  );
}

/**
 * Runs saves and reports how they went. Success messages fade; errors stay until dismissed.
 * `busy` is true while a save runs, and a second save cannot start until it ends.
 */
export function useSave() {
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  useEffect(() => {
    if (!message || message.isError) return;
    const timer = setTimeout(() => setMessage(null), 4000);
    return () => clearTimeout(timer);
  }, [message]);

  const save = useCallback(async (action: () => Promise<string>): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setMessage(null);
    try {
      setMessage({ text: await action(), isError: false });
      return true;
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : "Something went wrong.", isError: true });
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);

  const notice =
    message &&
    createPortal(
      <div className="safe-top pointer-events-none fixed inset-x-0 top-0 z-[60] flex justify-center px-4">
        <div
          role={message.isError ? "alert" : "status"}
          className={`pointer-events-auto mt-3 flex max-w-md items-start gap-3 rounded-lg border bg-surface px-4 py-3 text-sm font-medium shadow-2xl ${
            message.isError ? "border-negative text-negative" : "border-positive text-positive"
          }`}
        >
          <span className="min-w-0 break-words">{message.text}</span>
          <button
            type="button"
            onClick={() => setMessage(null)}
            aria-label="Dismiss message"
            className="-m-1 shrink-0 rounded p-1.5 text-text-muted hover:text-text"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>,
      document.body
    );

  return { notice, busy, save };
}

export const chartTooltipStyle: React.CSSProperties = {
  backgroundColor: "var(--surface)",
  borderColor: "var(--border)",
  borderRadius: "8px",
  fontSize: "12px",
  color: "var(--text)",
};

export const chartTick = { fill: "var(--text-muted)", fontSize: 11 };
