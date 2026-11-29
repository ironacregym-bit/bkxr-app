import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import { acceptInvitation, acceptInvitationSchema } from "@/lib/membership";
import { ApiError, requireVerifiedGoogleUser, sendApiError } from "@/lib/server-auth";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }
  try {
    const user = await requireVerifiedGoogleUser(req, res);
    if (!process.env.ENAIBLE_URL || req.headers.origin !== process.env.ENAIBLE_URL) throw new ApiError(403, "Invalid request origin.");
    if (!z.object({}).strict().safeParse(req.query).success) return res.status(400).json({ error: "Invalid request." });
    if (!req.headers["content-type"]?.toLowerCase().startsWith("application/json")) return res.status(415).json({ error: "Content-Type must be application/json." });
    const parsed = acceptInvitationSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid invitation." });
    await acceptInvitation(parsed.data.token, user);
    return res.status(200).json({ ok: true });
  } catch (error) {
    return sendApiError(res, error, "Could not accept invitation.");
  }
}
