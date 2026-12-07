import { createHash } from "crypto";
import { z } from "zod";

const endpoint = z.string().trim().min(1).max(4096).url().refine((value) => {
  try { return new URL(value).protocol === "https:"; } catch { return false; }
}, "Push endpoint must use HTTPS");

export const pushEndpointSchema = z.object({ endpoint });
export const pushRegistrationSchema = z.object({
  subscription: z.object({
    endpoint,
    expirationTime: z.number().finite().nullable().optional(),
    keys: z.object({
      p256dh: z.string().min(1).max(512),
      auth: z.string().min(1).max(512),
    }),
  }),
});
export const pushStatusSchema = z.object({
  endpoint,
  subscription: pushRegistrationSchema.shape.subscription.optional(),
}).refine((value) => !value.subscription || value.subscription.endpoint === value.endpoint);

export function pushEndpointId(value: string) {
  return createHash("sha256").update(value).digest("hex");
}
