import { z } from "zod";

export function personalQuerySchema(maxLimit: number) {
  return z.object({
    email: z.string().trim().email().optional(),
    limit: z.coerce.number().int().min(1).max(maxLimit).optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
  }).strict().refine((value) => !value.from || !value.to || value.from <= value.to);
}
