// Allow only the signed-in proposing manager to inspect and approve a proposal.
import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import { approveProposal, proposalIdSchema, readProposal } from "@/lib/mcp-proposals";
import { ApiError, requireRole, requireTenantContext, sendApiError } from "@/lib/server-auth";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Method not allowed." });
  }
  try {
    const context = await requireTenantContext(req, res);
    requireRole(context, ["owner", "administrator"]);
    const id = z.object({ id: proposalIdSchema }).strict().safeParse(req.query);
    if (!id.success) return res.status(400).json({ error: "Invalid proposal ID." });
    if (req.method === "GET") return res.status(200).json(await readProposal(context, id.data.id));
    if (!process.env.ENAIBLE_URL || req.headers.origin !== process.env.ENAIBLE_URL) throw new ApiError(403, "Invalid request origin.");
    if (!req.headers["content-type"]?.toLowerCase().startsWith("application/json") ||
        !z.object({ approve: z.literal(true) }).strict().safeParse(req.body).success) {
      return res.status(400).json({ error: "Explicit approval required." });
    }
    return res.status(200).json(await approveProposal(context, id.data.id));
  } catch (error) {
    return sendApiError(res, error, "Could not approve proposal.");
  }
}
