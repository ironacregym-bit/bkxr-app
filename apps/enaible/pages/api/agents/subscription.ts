import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import { agentIdSchema, agents } from "@/lib/agent-catalogue";
import { createBillingPortal, getAgentSubscription, startAgentCheckout } from "@/lib/agent-subscription";
import { ApiError, requireRole, requireTenantContext, sendApiError } from "@/lib/server-auth";

const querySchema = z.object({ agentId: agentIdSchema }).strict();
const actionSchema = z.object({ agentId: agentIdSchema, action: z.enum(["checkout", "portal"]) }).strict();

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const context = await requireTenantContext(req, res);
    if (req.method === "GET") {
      requireRole(context, ["platform_admin", "owner", "administrator", "operator", "approver", "read_only"]);
      const parsed = querySchema.safeParse(req.query);
      if (!parsed.success) return res.status(400).json({ error: "Invalid agent ID" });
      const state = await getAgentSubscription(context.tenantId, parsed.data.agentId);
      return res.status(200).json({
        agent: agents[parsed.data.agentId],
        tenantId: context.tenantId,
        organisationName: context.tenantName,
        status: state.status,
        canWrite: state.canWrite,
        canSubscribe: state.replaceable || state.status === "checkout_open" || state.status === "checkout_pending",
        canManageBilling: Boolean(state.customerId),
        canManage: context.role === "owner",
        canUseAgent: context.role !== "read_only",
        canViewInvoicePilot: ["owner", "administrator"].includes(context.role),
        canConfigureAgent: ["platform_admin", "owner", "administrator"].includes(context.role),
        canApproveAgent: ["platform_admin", "owner", "administrator", "approver"].includes(context.role),
      });
    }
    if (req.method !== "POST") {
      res.setHeader("Allow", "GET, POST");
      return res.status(405).json({ error: "Method not allowed" });
    }
    requireRole(context, ["owner"]);
    if (!z.object({}).strict().safeParse(req.query).success) throw new ApiError(400, "Invalid request");
    if (!process.env.ENAIBLE_URL || req.headers.origin !== process.env.ENAIBLE_URL) throw new ApiError(403, "Invalid request origin");
    if (req.headers["x-expected-organization"] !== context.tenantId) throw new ApiError(409, "Your selected organisation changed. Reload this page.");
    if (!req.headers["content-type"]?.toLowerCase().startsWith("application/json")) return res.status(415).json({ error: "Content-Type must be application/json" });
    const parsed = actionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid subscription action" });
    const url = parsed.data.action === "checkout"
      ? await startAgentCheckout(context.tenantId, parsed.data.agentId, context.uid)
      : await createBillingPortal(context.tenantId, parsed.data.agentId);
    return res.status(200).json({ url });
  } catch (error) {
    return sendApiError(res, error, "Could not manage agent subscription");
  }
}
