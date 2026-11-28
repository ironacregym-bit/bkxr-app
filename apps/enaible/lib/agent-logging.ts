import { adminDb } from "./server-auth";
import { ENAIBLE_TENANTS_COLLECTION } from "./collections";

export function executionRef(tenantId: string, executionId: string) {
  return adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(tenantId)
    .collection("enaible_agent_executions").doc(executionId);
}

export function runtimeEventsRef(tenantId: string) {
  return adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(tenantId).collection("enaible_agent_runtime_logs");
}

export async function logAgentEvent(input: {
  tenantId: string;
  agentId: string;
  executionId: string;
  level: "info" | "error";
  step: string;
}) {
  await runtimeEventsRef(input.tenantId).add({
      ...input,
      createdAt: new Date().toISOString(),
    });
}
