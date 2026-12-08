// Stage a proposal; this endpoint never applies a membership change.
import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import { requireMcpContext } from "@/lib/mcp-auth";
import { createProposal, proposalRequestSchema } from "@/lib/mcp-proposals";
import { sendApiError } from "@/lib/server-auth";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }
  try {
    const context = await requireMcpContext(req.headers.authorization);
    if (!z.object({}).strict().safeParse(req.query).success) return res.status(400).json({ error: "Invalid request." });
    const input = proposalRequestSchema.safeParse(req.body);
    if (!input.success) return res.status(400).json({ error: "Invalid proposal." });
    const proposal = await createProposal(context, input.data);
    return res.status(201).json(proposal);
  } catch (error) {
    return sendApiError(res, error, "Could not stage proposal.");
  }
}
