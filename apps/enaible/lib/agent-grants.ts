import { z } from "zod";
import { agentIdSchema, type AgentId } from "./agent-catalogue";
import { ENAIBLE_TENANTS_COLLECTION, isActiveTenant } from "./collections";
import { adminDb, ApiError, type TenantContext } from "./server-auth";

const grantSchema = z.object({
  tenantId: z.string().min(1),
  agentId: agentIdSchema,
  active: z.boolean(),
  updatedAt: z.string().datetime(),
  updatedBy: z.string().min(1),
}).strict();

export function isPlatformAdministrator(uid: string): boolean {
  return Boolean(uid) && (process.env.ENAIBLE_PLATFORM_ADMIN_UIDS || "")
    .split(",").map((value) => value.trim()).filter(Boolean).includes(uid);
}

function grantRef(tenantId: string, agentId: AgentId) {
  return adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(tenantId)
    .collection("enaible_agent_grants").doc(agentId);
}

function parseGrant(value: unknown, tenantId: string, agentId: AgentId) {
  const parsed = grantSchema.safeParse(value);
  if (!parsed.success || parsed.data.tenantId !== tenantId || parsed.data.agentId !== agentId) {
    throw new Error("Invalid agent grant");
  }
  return parsed.data;
}

export async function hasAgentGrant(tenantId: string, agentId: AgentId) {
  const snapshot = await grantRef(tenantId, agentId).get();
  return snapshot.exists ? parseGrant(snapshot.data(), tenantId, agentId).active : false;
}

export async function setAgentGrant(context: TenantContext, agentId: AgentId, active: boolean) {
  if (!isPlatformAdministrator(context.uid)) throw new ApiError(403, "Platform administrator access required");
  const tenantRef = adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(context.tenantId);
  const memberRef = tenantRef.collection("members").doc(context.uid);
  const ref = grantRef(context.tenantId, agentId);
  await adminDb.runTransaction(async (tx) => {
    const [tenant, member, current] = await Promise.all([tx.get(tenantRef), tx.get(memberRef), tx.get(ref)]);
    if (!isPlatformAdministrator(context.uid) || !tenant.exists || tenant.get("tenantId") !== context.tenantId ||
        !isActiveTenant(tenant.get("status")) || !member.exists || member.get("tenantId") !== context.tenantId ||
        member.get("userId") !== context.uid || !["owner", "administrator", "platform_admin"].includes(member.get("role"))) {
      throw new ApiError(403, "Platform administrator membership is no longer available");
    }
    if (current.exists && parseGrant(current.data(), context.tenantId, agentId).active === active) return;
    const updatedAt = new Date().toISOString();
    tx.set(ref, { tenantId: context.tenantId, agentId, active, updatedAt, updatedBy: context.uid });
    tx.create(tenantRef.collection("enaible_agent_grant_audit").doc(), {
      tenantId: context.tenantId, agentId, active, createdAt: updatedAt, createdBy: context.uid,
    });
  });
}
