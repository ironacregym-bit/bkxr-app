import { z } from "zod";

const documentId = z.string().trim().min(1).max(1500).refine((id) => !id.includes("/") && id !== "." && id !== "..");
const date = z.string().trim().min(1).max(40).refine((value) => Number.isFinite(Date.parse(value)));
const day = z.iso.date();

export const completionQuerySchema = z.object({
  email: z.string().trim().email().optional(),
  user_email: z.string().trim().email().optional(),
  workout_id: documentId.optional(),
  from: date.optional(),
  to: date.optional(),
  cursor: documentId.optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
  summary: z.literal("day").optional(),
  date: day.optional(),
  planned_workout_id: documentId.optional(),
}).strict().refine((value) => !value.from || !value.to || Date.parse(value.from) <= Date.parse(value.to))
  .refine((value) => value.summary !== "day" || Boolean(value.date));

export function matchesSessionEmail(value: string | undefined, sessionEmail: string): boolean {
  return !value || value.toLowerCase() === sessionEmail;
}
