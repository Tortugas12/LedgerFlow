/**
 * Strict UX helper for numeric inputs:
 * - Zero values render as empty string "" so muted placeholder="0" is shown.
 * - Eliminates the "8 -> 80" sticky zero bug globally.
 */
export function formatNumericInputValue(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value) || value === 0) {
    return "";
  }
  return String(Number(value.toFixed(4)));
}

export function parseNumericInput(raw: string): number {
  const cleaned = raw.replace(/[$,\s]/g, "").trim();
  if (cleaned === "" || cleaned === "-" || cleaned === ".") {
    return 0;
  }
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

export function sanitizeDecimalDraft(raw: string, allowNegative = false): string {
  const stripped = raw.replace(allowNegative ? /[^0-9.-]/g : /[^0-9.]/g, "");
  let result = "";
  let hasDot = false;
  for (let i = 0; i < stripped.length; i += 1) {
    const ch = stripped[i];
    if (ch === "-") {
      if (allowNegative && i === 0) result += ch;
      continue;
    }
    if (ch === ".") {
      if (!hasDot) {
        hasDot = true;
        result += ch;
      }
      continue;
    }
    result += ch;
  }
  // Avoid leading zeros like "08" -> "8", while keeping "0." intact
  if (/^0[0-9]/.test(result)) {
    result = result.replace(/^0+/, "") || "0";
  }
  if (/^-0[0-9]/.test(result)) {
    result = "-" + (result.slice(2).replace(/^0+/, "") || "0");
  }
  return result;
}

export function sanitizeIntegerDraft(raw: string): string {
  const digits = raw.replace(/[^0-9]/g, "");
  if (digits === "") return "";
  const stripped = digits.replace(/^0+/, "");
  return stripped === "" ? "" : stripped;
}
