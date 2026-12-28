"use client";

import React, { useEffect, useState } from "react";
import {
  formatNumericInputValue,
  parseNumericInput,
  sanitizeDecimalDraft,
  sanitizeIntegerDraft,
} from "@/lib/numeric";

interface NumericInputProps {
  value: number;
  onChange: (value: number) => void;
  integerOnly?: boolean;
  allowNegative?: boolean;
  placeholder?: string;
  className?: string;
  id?: string;
  name?: string;
  ariaLabel?: string;
  disabled?: boolean;
  onBlur?: () => void;
}

/**
 * Global numeric input enforcing LedgerFlow UX rules:
 * - No up/down spinner arrows (type="text" + inputMode)
 * - Zero renders as empty string "" with muted placeholder="0" (no "8 -> 80" sticky zero)
 * - Non-zero values auto-select on focus
 */
export function NumericInput({
  value,
  onChange,
  integerOnly = false,
  allowNegative = false,
  placeholder = "0",
  className = "",
  id,
  name,
  ariaLabel,
  disabled = false,
  onBlur,
}: NumericInputProps) {
  const [draft, setDraft] = useState<string>(() => formatNumericInputValue(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(formatNumericInputValue(value));
    }
  }, [value, focused]);

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    setFocused(true);
    if (draft !== "" && draft !== "0") {
      // Auto-select non-zero text for instant replacement
      requestAnimationFrame(() => e.target.select());
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextDraft = integerOnly
      ? sanitizeIntegerDraft(e.target.value)
      : sanitizeDecimalDraft(e.target.value, allowNegative);
    setDraft(nextDraft);
    onChange(parseNumericInput(nextDraft));
  };

  const handleBlur = () => {
    setFocused(false);
    const parsed = parseNumericInput(draft);
    onChange(parsed);
    setDraft(formatNumericInputValue(parsed));
    onBlur?.();
  };

  return (
    <input
      id={id}
      name={name}
      type="text"
      inputMode={integerOnly ? "numeric" : "decimal"}
      autoComplete="off"
      value={draft}
      placeholder={placeholder}
      aria-label={ariaLabel}
      disabled={disabled}
      onFocus={handleFocus}
      onChange={handleChange}
      onBlur={handleBlur}
      className={`lf-input tabular-nums ${className}`}
    />
  );
}
