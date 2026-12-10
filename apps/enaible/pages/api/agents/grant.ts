import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import { agentIdSchema } from "@/lib/agent-catalogue";
import { hasAgentGrant, isPlatformAdministrator, setAgentGrant } from "@/lib/agent-grants";
import { ApiError, requireTenantContext, sendApiError } from "@/lib/server-auth";

const querySchema = z.object({ agentId: agentIdSchema }).strict();
const actionSchema = z.object({ agentId: agentIdSchema, active: z.boolean() }).strict();

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const context = await requireTenantContext(req, res);
    if (!isPlatformAdministrator(context.uid) || !["owner", "administrator", "platform_admin"].includes(context.role)) {
      throw new ApiError(403, "Platform administrator access required");
    }
    if (req.method === "GET") {
      const input = querySchema.safeParse(req.query);
      if (!input.success) throw new ApiError(400, "Invalid agent");
      return res.status(200).json({ active: await hasAgentGrant(context.tenantId, input.data.agentId), tenantId: context.tenantId, organisationName: context.tenantName });
    }
    if (req.method !== "POST") {
      res.setHeader("Allow", "GET, POST");
      return res.status(405).json({ error: "Method not allowed" });
    }
    if (!z.object({}).strict().safeParse(req.query).success) throw new ApiError(400, "Invalid request");
    if (!process.env.ENAIBLE_URL || req.headers.origin !== process.env.ENAIBLE_URL) throw new ApiError(403, "Invalid request origin");
    if (req.headers["x-expected-organization"] !== context.tenantId) throw new ApiError(409, "Your selected organisation changed. Reload this page.");
    if (!req.headers["content-type"]?.toLowerCase().startsWith("application/json")) throw new ApiError(415, "Content-Type must be application/json");
    const input = actionSchema.safeParse(req.body);
    if (!input.success) throw new ApiError(400, "Invalid grant");
    await setAgentGrant(context, input.data.agentId, input.data.active);
    return res.status(200).json({ active: input.data.active });
  } catch (error) {
    return sendApiError(res, error, "Could not manage agent access");
  }
}
