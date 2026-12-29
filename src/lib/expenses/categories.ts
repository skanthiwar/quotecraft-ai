import type { ExpenseCategory } from "@/db/schema/expenses";

export const categoryLabels: Record<ExpenseCategory, string> = {
  software: "Software and tools",
  internet_phone: "Internet and phone",
  travel: "Travel",
  rent_office: "Rent and office",
  contractors: "Contractors and freelancers",
  professional_fees: "Professional fees",
  marketing: "Marketing",
  equipment: "Equipment",
  bank_charges: "Bank charges",
  other: "Other",
};
