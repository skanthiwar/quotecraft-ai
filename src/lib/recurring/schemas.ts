import { z } from "zod";
import { recurringFrequencies } from "@/db/schema/recurring";
import { addDays, isValidIsoDate, todayIst } from "@/lib/dates";

const isoDate = z.string().refine(isValidIsoDate, "Enter a valid date");

export const newScheduleSchema = z.object({
  sourceId: z.uuid(),
  frequency: z.enum(recurringFrequencies),
  startDate: isoDate,
  endDate: isoDate.nullable().optional(),
  dueDays: z.number().int().min(0).max(120),
});

/** The first draft is made by the early-morning job, so the earliest start is tomorrow. */
export const earliestStart = (today = todayIst()) => addDays(today, 1);

export const scheduleActiveSchema = z.object({ active: z.boolean() });
