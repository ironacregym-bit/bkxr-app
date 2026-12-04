import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import { agentDraftActionSchema } from "@/lib/agent-drafts-schema";
import { changeAgentDraft, listAgentDrafts } from "@/lib/agent-drafts";
import { ApiError, requireRole, requireTenantContext, sendApiError } from "@/lib/server-auth";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const context = await requireTenantContext(req, res);
    requireRole(context, ["owner", "administrator"]);
    if (!z.object({}).strict().safeParse(req.query).success) throw new ApiError(400, "Invalid request.");
    if (req.method === "GET") return res.status(200).json({ tenantId: context.tenantId, drafts: await listAgentDrafts(context) });
    if (req.method !== "POST") {
      res.setHeader("Allow", "GET, POST");
      return res.status(405).json({ error: "Method not allowed." });
    }
    if (!process.env.ENAIBLE_URL || req.headers.origin !== process.env.ENAIBLE_URL) throw new ApiError(403, "Invalid request origin.");
    // This header detects a tab's stale selection; the server-derived tenant remains authoritative.
    if (req.headers["x-expected-organization"] !== context.tenantId) throw new ApiError(409, "Your active organisation changed. Reload the builder.");
    if (!req.headers["content-type"]?.toLowerCase().startsWith("application/json")) throw new ApiError(415, "Content-Type must be application/json.");
    const parsed = agentDraftActionSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "Invalid agent draft. Check the name and instructions.");
    await changeAgentDraft(context, parsed.data);
    return res.status(parsed.data.action === "create" ? 201 : 200).json({ ok: true });
  } catch (error) {
    return sendApiError(res, error, "Could not manage agent drafts.");
  }
}
