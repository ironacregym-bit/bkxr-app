import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import { adminDb, ApiError, requireRole, requireTenantContext, sendApiError } from "@/lib/server-auth";
import { documentIdSchema } from "@/lib/agent-schemas";
import { executionRef, runtimeEventsRef } from "@/lib/agent-logging";
import { ENAIBLE_TENANTS_COLLECTION } from "@/lib/collections";

const querySchema = z.object({
  agentId: documentIdSchema,
  executionId: documentIdSchema.optional(),
}).strict();

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  try {
    const context = await requireTenantContext(req, res);
    requireRole(context, ["platform_admin", "owner", "administrator", "operator", "approver"]);
    const parsed = querySchema.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ error: "Invalid agent or execution ID" });
    const { agentId, executionId } = parsed.data;
    if (executionId) {
      const execution = await executionRef(context.tenantId, executionId).get();
      if (!execution.exists || execution.get("tenantId") !== context.tenantId || execution.get("agentId") !== agentId) throw new ApiError(404, "Execution not found");
      const snapshot = await runtimeEventsRef(context.tenantId)
        .where("tenantId", "==", context.tenantId).where("executionId", "==", executionId).limit(100).get();
      const events = snapshot.docs.map((doc) => {
        const event = doc.data();
        if (event.tenantId !== context.tenantId || event.agentId !== agentId || event.executionId !== executionId) throw new Error("Invalid runtime event");
        return { id: doc.id, level: event.level, step: event.step, createdAt: event.createdAt };
      });
      events.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
      return res.status(200).json({ events });
    }
    const snapshot = await adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(context.tenantId)
      .collection("enaible_agent_executions").where("tenantId", "==", context.tenantId)
      .where("agentId", "==", agentId).limit(100).get();
    const executions = snapshot.docs.map((doc) => {
      const record = doc.data();
      if (record.tenantId !== context.tenantId || record.agentId !== agentId || record.executionId !== doc.id) throw new Error("Invalid execution record");
      return { executionId: doc.id, agentId, status: record.status, startedAt: record.startedAt, completedAt: record.completedAt || null, draftId: record.draftId || null };
    });
    executions.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
    return res.status(200).json({ executions });
  } catch (error) {
    return sendApiError(res, error, "Could not load agent logs");
  }
}
