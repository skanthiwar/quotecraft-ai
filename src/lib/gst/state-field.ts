import { z } from "zod";
import { canonicalState } from "./states";

/**
 * The "state" field of a business or client: blank, or a state we can read, saved in its official spelling. Free text used to be
 * accepted, and a typo ("Maharastra") quietly broke the GSTR-1 place of supply, so anything we cannot read is now asked about.
 */
export const stateField = z
  .string()
  .trim()
  .max(80)
  .transform((v) => (v === "" ? null : (canonicalState(v) ?? v)))
  .refine((v) => v === null || canonicalState(v) !== null, "Choose a state from the list.");
