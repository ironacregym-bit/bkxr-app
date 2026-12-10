// Issue a short-lived connection token only to a signed-in organisation manager.
import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import { createMcpConnection } from "@/lib/mcp-auth";
import { ApiError, requireRole, requireTenantContext, sendApiError } from "@/lib/server-auth";

const requestSchema = z.object({ workflowMaxRead: z.boolean().default(false) }).strict();

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }
  try {
    const context = await requireTenantContext(req, res);
    requireRole(context, ["owner", "administrator"]);
    if (!process.env.ENAIBLE_URL || req.headers.origin !== process.env.ENAIBLE_URL) throw new ApiError(403, "Invalid request origin.");
    if (!z.object({}).strict().safeParse(req.query).success) return res.status(400).json({ error: "Invalid request." });
    const request = requestSchema.safeParse(req.body ?? {});
    if (!request.success) return res.status(400).json({ error: "Invalid request." });
    return res.status(201).json(await createMcpConnection(context, request.data));
  } catch (error) {
    return sendApiError(res, error, "Could not create an MCP connection.");
  }
}
