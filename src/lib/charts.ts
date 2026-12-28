export type ChartRange = "YTD" | "1Y" | "3Y" | "5Y" | "ALL";

export interface SnapshotPoint {
  snapshotDate: string;
  checkingTotal: number;
  savingsTotal: number;
  debtTotal: number;
}

export function filterSnapshotsByRange(
  points: SnapshotPoint[],
  range: ChartRange,
  todayIso = "2026-12-28"
): SnapshotPoint[] {
  if (points.length === 0) return [];
  const sorted = [...points].sort((a, b) => a.snapshotDate.localeCompare(b.snapshotDate));

  if (range === "ALL") return sorted;

  const [y, m, d] = todayIso.split("-").map(Number);
  const cutoffDate = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));

  if (range === "YTD") {
    cutoffDate.setUTCMonth(0, 1);
  } else if (range === "1Y") {
    cutoffDate.setUTCFullYear(cutoffDate.getUTCFullYear() - 1);
  } else if (range === "3Y") {
    cutoffDate.setUTCFullYear(cutoffDate.getUTCFullYear() - 3);
  } else if (range === "5Y") {
    cutoffDate.setUTCFullYear(cutoffDate.getUTCFullYear() - 5);
  }

  const cutoffIso = cutoffDate.toISOString().slice(0, 10);
  const filtered = sorted.filter((p) => p.snapshotDate >= cutoffIso);
  return filtered.length > 0 ? filtered : sorted.slice(-1);
}

export function computeRangeDelta(values: number[]): { delta: number; pct: number } {
  if (values.length < 2) return { delta: 0, pct: 0 };
  const first = values[0];
  const last = values[values.length - 1];
  const delta = Number((last - first).toFixed(2));
  const pct = first !== 0 ? Number(((delta / Math.abs(first)) * 100).toFixed(1)) : 0;
  return { delta, pct };
}
