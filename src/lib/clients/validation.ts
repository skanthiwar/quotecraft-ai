import { z } from "zod";
import { isValidGstin } from "@/lib/business/gstin";

const blankToNull = (v: string) => (v === "" ? null : v);
const optional = (max: number) => z.string().trim().max(max).transform(blankToNull);

export const clientSchema = z.object({
  name: z.string().trim().min(1, "Client name is required").max(120),
  email: z
    .string()
    .trim()
    .max(160)
    .transform(blankToNull)
    .refine((v) => v === null || z.email().safeParse(v).success, "Enter a valid email address."),
  phone: z
    .string()
    .trim()
    .max(20)
    .transform(blankToNull)
    .refine((v) => v === null || /^[0-9+()\-\s]{6,20}$/.test(v), "Enter a valid phone number."),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .max(15)
    .transform(blankToNull)
    .refine((v) => v === null || isValidGstin(v), "This GSTIN is not valid. Check it for typing mistakes."),
  address: optional(300),
  city: optional(80),
  state: optional(80),
  pincode: z
    .string()
    .trim()
    .transform(blankToNull)
    .refine((v) => v === null || /^[1-9][0-9]{5}$/.test(v), "Enter a 6-digit PIN code."),
  notes: optional(1000),
});

export type ClientData = z.output<typeof clientSchema>;
