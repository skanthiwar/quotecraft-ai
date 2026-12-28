import { z } from "zod";
import { isValidUpiId } from "@/lib/payments/upi";
import { isValidGstin } from "./gstin";

/** Blank input becomes null, so "not provided" is stored one consistent way. */
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v));

export const profileSchema = z.object({
  businessName: z.string().trim().min(1, "Business name is required").max(120),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .max(15)
    .transform((v) => (v === "" ? null : v))
    .refine((v) => v === null || isValidGstin(v), "This GSTIN is not valid. Check it for typing mistakes."),
  address: optional(300),
  city: optional(80),
  state: optional(80),
  pincode: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .refine((v) => v === null || /^[1-9][0-9]{5}$/.test(v), "Enter a 6-digit PIN code."),
  email: z
    .string()
    .trim()
    .max(160)
    .transform((v) => (v === "" ? null : v))
    .refine((v) => v === null || z.email().safeParse(v).success, "Enter a valid email address."),
  phone: z
    .string()
    .trim()
    .max(20)
    .transform((v) => (v === "" ? null : v))
    .refine((v) => v === null || /^[0-9+()\-\s]{6,20}$/.test(v), "Enter a valid phone number."),
  website: optional(120),
  paymentDetails: optional(600),
  upiId: z
    .string()
    .trim()
    .max(100)
    .default("")
    .transform((v) => (v === "" ? null : v))
    .refine((v) => v === null || isValidUpiId(v), "Enter a UPI ID like name@bank."),
  defaultTerms: optional(1500),
});

export type ProfileInput = z.input<typeof profileSchema>;
export type ProfileData = z.output<typeof profileSchema>;
