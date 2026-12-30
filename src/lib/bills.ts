import { daysBetween } from "@/lib/dates";

/** A bill counts as paid only until its next billing cycle starts. */
export function isBillPaidNow(frequency: string, paidOn: string | null, today: string): boolean {
  if (!paidOn) return false;
  if (frequency === "annual") return paidOn.slice(0, 4) === today.slice(0, 4);
  if (frequency === "biweekly") return daysBetween(paidOn, today) < 14;
  return paidOn.slice(0, 7) === today.slice(0, 7);
}
