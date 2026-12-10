import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import { completeWorkflowMaxConnection } from "@/lib/workflowmax-connection";
import { ApiError, requireRole, requireTenantContext } from "@/lib/server-auth";

const querySchema = z.object({
  state: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  code: z.string().min(1).max(4096).optional(),
  error: z.string().max(200).optional(),
  error_description: z.string().max(2000).optional(),
}).strict().refine((value) => Boolean(value.code) !== Boolean(value.error));

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed." });
  }
  const parsed = querySchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: "Invalid authorization callback." });
  try {
    const context = await requireTenantContext(req, res);
    requireRole(context, ["owner", "administrator"]);
    await completeWorkflowMaxConnection(context, { state: parsed.data.state, code: parsed.data.code });
    return res.redirect(303, "/workflowmax?result=connected");
  } catch (error) {
    console.error("[WorkflowMax callback] connection failed", error instanceof Error ? error.name : "UnknownError");
    const status = error instanceof ApiError ? error.statusCode : 500;
    return res.status(status).send("WorkflowMax connection failed. Return to EnAIble and try again.");
  }
}
