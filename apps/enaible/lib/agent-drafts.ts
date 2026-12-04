import { z } from "zod";
import { ENAIBLE_TENANTS_COLLECTION, isActiveTenant } from "./collections";
import { documentIdSchema } from "./agent-schemas";
import { agentDraftInputSchema, type AgentDraft, type AgentDraftAction } from "./agent-drafts-schema";
import { adminDb, ApiError, type TenantContext } from "./server-auth";

const storedDraftSchema = agentDraftInputSchema.extend({
  tenantId: documentIdSchema,
  revision: z.number().int().min(1).max(1000000),
  createdBy: documentIdSchema,
  updatedBy: documentIdSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
}).strict();

const tenantRef = (tenantId: string) => adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(tenantId);

function parseDraft(id: string, value: unknown, tenantId: string): AgentDraft {
  const parsed = storedDraftSchema.safeParse(value);
  if (!documentIdSchema.safeParse(id).success || !parsed.success || parsed.data.tenantId !== tenantId) {
    throw new Error("Invalid agent draft record.");
  }
  const { name, description, instructions, revision, createdAt, updatedAt } = parsed.data;
  return { id, name, description, instructions, revision, createdAt, updatedAt };
}

export async function listAgentDrafts(context: TenantContext): Promise<AgentDraft[]> {
  const snapshot = await tenantRef(context.tenantId).collection("agent_drafts")
    .where("tenantId", "==", context.tenantId).limit(51).get();
  if (snapshot.size > 50) throw new ApiError(409, "Too many agent drafts to display.");
  return snapshot.docs.map((doc) => parseDraft(doc.id, doc.data(), context.tenantId))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function changeAgentDraft(context: TenantContext, action: AgentDraftAction): Promise<void> {
  const tenant = tenantRef(context.tenantId);
  const drafts = tenant.collection("agent_drafts");
  const target = action.action === "create" ? drafts.doc() : drafts.doc(action.id);

  await adminDb.runTransaction(async (tx) => {
    // Recheck membership in the transaction so a stale session cannot write after removal.
    const [organization, member, current] = await Promise.all([
      tx.get(tenant),
      tx.get(tenant.collection("members").doc(context.uid)),
      action.action === "create"
        ? tx.get(drafts.where("tenantId", "==", context.tenantId).limit(50))
        : tx.get(target),
    ]);
    if (!organization.exists || organization.get("tenantId") !== context.tenantId || !isActiveTenant(organization.get("status")) ||
        !member.exists || member.get("tenantId") !== context.tenantId || member.get("userId") !== context.uid ||
        !["owner", "administrator"].includes(member.get("role"))) {
      throw new ApiError(403, "Agent management access is no longer available.");
    }

    const now = new Date().toISOString();
    if (action.action === "create") {
      if (!("size" in current)) throw new Error("Invalid agent draft query.");
      if (current.size >= 50) throw new ApiError(409, "Maximum of 50 agent drafts reached.");
      tx.create(target, { ...action.draft, tenantId: context.tenantId, revision: 1, createdBy: context.uid, updatedBy: context.uid, createdAt: now, updatedAt: now });
    } else {
      if (!("exists" in current) || !current.exists || current.get("tenantId") !== context.tenantId) throw new ApiError(404, "Agent draft not found.");
      const previous = parseDraft(current.id, current.data(), context.tenantId);
      if (previous.revision !== action.revision) throw new ApiError(409, "This draft changed. Reload it before making changes.");
      if (action.action === "delete") tx.delete(target);
      else {
        if (previous.revision >= 1000000) throw new ApiError(409, "This draft has reached its revision limit.");
        tx.update(target, { ...action.draft, revision: previous.revision + 1, updatedAt: now, updatedBy: context.uid });
      }
    }
    tx.create(tenant.collection("agent_draft_audit").doc(), {
      tenantId: context.tenantId, actorId: context.uid, agentId: target.id, action: action.action, createdAt: now,
    });
  });
}
