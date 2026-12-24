import { addDays, addMonths } from "@/lib/dates";
import type { RecurringFrequency } from "@/db/schema/recurring";

export const frequencyLabels: Record<RecurringFrequency, string> = {
  weekly: "Every week",
  monthly: "Every month",
  quarterly: "Every 3 months",
  yearly: "Every year",
};

/** The k-th run date (k = 0 is the start date), always counted from the start so month-end days do not drift. */
export function occurrence(start: string, frequency: RecurringFrequency, k: number): string {
  switch (frequency) {
    case "weekly":
      return addDays(start, 7 * k);
    case "monthly":
      return addMonths(start, k);
    case "quarterly":
      return addMonths(start, 3 * k);
    case "yearly":
      return addMonths(start, 12 * k);
  }
}

/** The first run date on or after `from`. A schedule that missed several periods gets ONE draft, not a pile. */
export function firstOnOrAfter(start: string, frequency: RecurringFrequency, from: string): string {
  for (let k = 0; k < 5000; k++) {
    const d = occurrence(start, frequency, k);
    if (d >= from) return d;
  }
  return occurrence(start, frequency, 5000);
}
