import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import { createInvitation, changeMembership, listMemberships, membershipActionSchema } from "@/lib/membership";
import { ApiError, requireRole, requireTenantContext, sendApiError } from "@/lib/server-auth";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const context = await requireTenantContext(req, res);
    requireRole(context, ["owner", "administrator"]);
    if (!z.object({}).strict().safeParse(req.query).success) return res.status(400).json({ error: "Invalid request." });
    if (req.method === "GET") return res.status(200).json(await listMemberships(context));
    if (req.method !== "POST") {
      res.setHeader("Allow", "GET, POST");
      return res.status(405).json({ error: "Method not allowed." });
    }
    if (!process.env.ENAIBLE_URL || req.headers.origin !== process.env.ENAIBLE_URL) throw new ApiError(403, "Invalid request origin.");
    if (!req.headers["content-type"]?.toLowerCase().startsWith("application/json")) return res.status(415).json({ error: "Content-Type must be application/json." });
    const parsed = membershipActionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid membership request." });
    if (parsed.data.action === "invite") {
      const token = await createInvitation(context, parsed.data.invitation);
      return res.status(201).json({ token });
    }
    await changeMembership(context, parsed.data);
    return res.status(200).json({ ok: true });
  } catch (error) {
    return sendApiError(res, error, "Could not manage organisation members.");
  }
}
