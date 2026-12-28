/**
 * Plans and what each allows. PLACEHOLDER numbers: confirm them (and the price, which must match the
 * Razorpay plan you create) before charging real customers. All limits are enforced on the server.
 *
 * "beta" is what everyone has while billing is not switched on (no Razorpay keys): the generous limits the
 * app has always had, so nothing changes for anyone until you decide to charge.
 */
export type PlanId = "beta" | "trial" | "free" | "pro";

export interface PlanLimits {
  name: string;
  /** New documents (quotations, proposals, invoices, credit notes, repeat drafts) per calendar month. null = no monthly cap. */
  documentsPerMonth: number | null;
  aiDraftsPerMonth: number;
  /** Repeating invoices running at once. */
  recurringSchedules: number;
}

export const PLANS: Record<PlanId, PlanLimits> = {
  beta: { name: "Beta", documentsPerMonth: null, aiDraftsPerMonth: 20, recurringSchedules: 20 },
  /** The free introductory period: Pro-level allowances (see trial.ts). Only used while billing is on. */
  trial: { name: "Free trial", documentsPerMonth: null, aiDraftsPerMonth: 100, recurringSchedules: 20 },
  free: { name: "Free", documentsPerMonth: 10, aiDraftsPerMonth: 5, recurringSchedules: 1 },
  pro: { name: "Pro", documentsPerMonth: null, aiDraftsPerMonth: 100, recurringSchedules: 20 },
};

/** Display price of Pro per month, in rupees. Must match the plan created in the Razorpay dashboard. */
export const PRO_PRICE_INR_PER_MONTH = 499;
