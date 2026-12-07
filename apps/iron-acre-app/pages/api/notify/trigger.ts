
// pages/api/notify/trigger.ts
import type { NextApiRequest, NextApiResponse } from "next";
import { sendScenario } from "../../../lib/messenger";
import { requireTrustedAdmin } from "../../../lib/require-trusted-admin";
import { z } from "zod";

const requestSchema = z.object({
  email: z.string().trim().email().max(254).optional(),
  key: z.string().trim().min(1).max(100).regex(/^[A-Za-z0-9_-]+$/),
  context: z.record(z.string().max(200), z.unknown()).optional().default({}),
  force: z.boolean().optional().default(false),
}).strict();

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "Method not allowed" }); }
  const adminEmail = await requireTrustedAdmin(req, res);
  if (!adminEmail) return;
  const parsed = requestSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid notification request" });

  try {
    const { email, key, context, force } = parsed.data;
    const resp = await sendScenario({ email: (email || adminEmail).toLowerCase(), key, context, force });
    return res.status(200).json(resp);
  } catch (e: any) {
    console.error("[notify/trigger]", e?.message || e);
    return res.status(500).json({ error: "Failed to trigger notification" });
  }
}
