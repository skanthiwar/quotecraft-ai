import type { ExpenseFrequency } from "@/db/schema/expenses";

/** Plain labels, in a file with no database code so browser components can import it. */
export const expenseFrequencyLabels: Record<ExpenseFrequency, string> = {
  monthly: "Every month",
  quarterly: "Every 3 months",
  yearly: "Every year",
};
