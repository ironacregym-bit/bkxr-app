import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import { WorkflowMaxError } from "@pt/workflowmax";
import { workflowMaxClient } from "@/lib/workflowmax-connection";
import { ApiError, requireRole, requireTenantContext, sendApiError } from "@/lib/server-auth";

const querySchema = z.object({
  resource: z.enum(["clients", "jobs", "contacts", "leads", "quotes", "invoices", "timesheets"]),
  id: z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/).optional(),
  page: z.coerce.number().int().min(1).max(100000).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
}).strict().superRefine((data, ctx) => {
  if (data.id && data.resource !== "jobs" && !z.uuid().safeParse(data.id).success) ctx.addIssue({ code: "custom", path: ["id"], message: "Expected UUID." });
  if ((!data.id && data.resource === "contacts") || (data.id && (data.page !== undefined || data.pageSize !== undefined))) {
    ctx.addIssue({ code: "custom", message: "Invalid read request." });
  }
});

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed." });
  }
  try {
    const context = await requireTenantContext(req, res);
    requireRole(context, ["owner", "administrator"]);
    const parsed = querySchema.safeParse(req.query);
    if (!parsed.success) throw new ApiError(400, "Invalid WorkflowMax read request.");
    const { resource, id, page, pageSize } = parsed.data;
    const client = await workflowMaxClient(context);
    if (id) return res.status(200).json(await client.getById({ resource, id }));
    if (resource === "contacts") throw new ApiError(400, "Contact ID is required.");
    return res.status(200).json(await client.list({ resource, page, pageSize }));
  } catch (error) {
    if (error instanceof WorkflowMaxError) {
      if (error.status === 429 && error.retryAfter && /^\d{1,5}$/.test(error.retryAfter)) res.setHeader("Retry-After", error.retryAfter);
      return res.status(error.status === 429 ? 429 : error.status === 404 ? 404 : 502).json({ error: "WorkflowMax could not complete the read." });
    }
    return sendApiError(res, error, "WorkflowMax read failed.");
  }
}
