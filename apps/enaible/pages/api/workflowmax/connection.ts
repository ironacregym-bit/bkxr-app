import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import { beginWorkflowMaxConnection, disconnectWorkflowMax, workflowMaxStatus } from "@/lib/workflowmax-connection";
import { ApiError, requireRole, requireTenantContext, sendApiError } from "@/lib/server-auth";

export const config = { api: { bodyParser: { sizeLimit: "2kb" } } };
const startSchema = z.object({ accountId: z.uuid() }).strict();
const disconnectSchema = z.object({ confirm: z.literal(true) }).strict();

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (!["GET", "POST", "DELETE"].includes(req.method || "")) {
    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "Method not allowed." });
  }
  try {
    const context = await requireTenantContext(req, res);
    requireRole(context, ["owner", "administrator"]);
    if (!z.object({}).strict().safeParse(req.query).success) throw new ApiError(400, "Invalid request.");
    if (req.method === "GET") return res.status(200).json(await workflowMaxStatus(context));
    if (!process.env.ENAIBLE_URL || req.headers.origin !== process.env.ENAIBLE_URL) throw new ApiError(403, "Invalid request origin.");
    if (!req.headers["content-type"]?.toLowerCase().startsWith("application/json")) throw new ApiError(415, "Content-Type must be application/json.");
    if (req.method === "POST") {
      const input = startSchema.safeParse(req.body);
      if (!input.success) throw new ApiError(400, "A valid WorkflowMax account ID is required.");
      return res.status(200).json(await beginWorkflowMaxConnection(context, input.data));
    }
    if (!disconnectSchema.safeParse(req.body).success) throw new ApiError(400, "Confirmation is required.");
    await disconnectWorkflowMax(context);
    return res.status(200).json({ ok: true });
  } catch (error) {
    if (!(error instanceof ApiError)) console.error("[WorkflowMax connection] request failed", error instanceof Error ? error.name : "UnknownError");
    return sendApiError(res, error instanceof ApiError ? error : new ApiError(500, "WorkflowMax connection is not configured."), "WorkflowMax connection failed.");
  }
}
