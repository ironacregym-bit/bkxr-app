// Read the connected manager's organisation members through the existing service.
import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import { requireMcpContext } from "@/lib/mcp-auth";
import { listMemberships } from "@/lib/membership";
import { sendApiError } from "@/lib/server-auth";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed." });
  }
  try {
    const context = await requireMcpContext(req.headers.authorization);
    if (!z.object({}).strict().safeParse(req.query).success) return res.status(400).json({ error: "Invalid request." });
    const result = await listMemberships(context);
    return res.status(200).json({ members: result.members });
  } catch (error) {
    return sendApiError(res, error, "Could not read organisation members.");
  }
}
