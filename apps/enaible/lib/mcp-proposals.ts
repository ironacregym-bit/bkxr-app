// Stage membership changes for a separate, signed-in human approval.
import { createHash } from "crypto";
import { z } from "zod";
import { membershipActionSchema, createInvitation, changeMembership } from "./membership";
import { adminDb, ApiError, type TenantContext } from "./server-auth";
import { ENAIBLE_TENANTS_COLLECTION, isActiveTenant } from "./collections";

export const proposedActionSchema = membershipActionSchema.refine((value) => value.action !== "revoke", "Unsupported action.");
export const proposalRequestSchema = z.object({
  requestId: z.uuid(),
  action: proposedActionSchema,
}).strict();
export const proposalIdSchema = z.string().regex(/^[a-f0-9]{64}$/);
const targetSchema = z.object({ email: z.string().nullable(), role: z.string() }).strict();

function proposalRef(context: TenantContext, id: string) {
  return adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(context.tenantId).collection("enaible_mcp_proposals").doc(id);
}

export async function createProposal(context: TenantContext, input: z.infer<typeof proposalRequestSchema>) {
  const id = createHash("sha256").update(`${context.uid}:${input.requestId}`).digest("hex");
  const ref = proposalRef(context, id);
  const action = JSON.stringify(input.action);
  const state = await adminDb.runTransaction(async (tx) => {
    const existing = await tx.get(ref);
    if (existing.exists) {
      const previous = proposedActionSchema.safeParse(existing.get("action"));
      if (existing.get("tenantId") !== context.tenantId || existing.get("createdBy") !== context.uid ||
          !previous.success || JSON.stringify(previous.data) !== action) {
        throw new ApiError(409, "Request ID already used for a different action.");
      }
      const state = existing.get("state");
      const expiresAt = existing.get("expiresAt");
      if (!["pending", "executing", "completed"].includes(state) || !Number.isSafeInteger(expiresAt)) throw new Error("Invalid proposal record.");
      return state === "pending" && expiresAt <= Date.now() ? "expired" : state;
    }
    let target: z.infer<typeof targetSchema> | undefined;
    if (input.action.action === "role" || input.action.action === "remove") {
      const member = await tx.get(adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(context.tenantId).collection("members").doc(input.action.userId));
      if (!member.exists || member.get("tenantId") !== context.tenantId || member.get("userId") !== input.action.userId ||
          typeof member.get("role") !== "string") throw new ApiError(404, "Member not found.");
      target = { email: typeof member.get("email") === "string" ? member.get("email") : null, role: member.get("role") };
    }
    tx.create(ref, {
      tenantId: context.tenantId, createdBy: context.uid, action: input.action,
      state: "pending", createdAt: Date.now(), expiresAt: Date.now() + 15 * 60 * 1000,
      ...(target ? { target } : {}),
    });
    return "pending";
  });
  return { id, state };
}

export async function readProposal(context: TenantContext, id: string) {
  const snapshot = await proposalRef(context, id).get();
  const data = snapshot.data();
  if (!snapshot.exists || data?.tenantId !== context.tenantId || data.createdBy !== context.uid) throw new ApiError(404, "Proposal not found.");
  const action = proposedActionSchema.safeParse(data.action);
  if (!action.success || typeof data.state !== "string" || typeof data.expiresAt !== "number") throw new Error("Invalid proposal record.");
  if (action.data.action === "role" || action.data.action === "remove") {
    const target = targetSchema.safeParse(data.target);
    if (!target.success) throw new Error("Invalid proposal target.");
    return { action: action.data, state: data.state, expiresAt: data.expiresAt, target: target.data };
  }
  return { action: action.data, state: data.state, expiresAt: data.expiresAt };
}

export async function approveProposal(context: TenantContext, id: string) {
  const ref = proposalRef(context, id);
  const tenant = adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(context.tenantId);
  const proposal = await adminDb.runTransaction(async (tx) => {
    const [proposal, organisation, member] = await Promise.all([
      tx.get(ref), tx.get(tenant), tx.get(tenant.collection("members").doc(context.uid)),
    ]);
    const data = proposal.data();
    const parsed = proposedActionSchema.safeParse(data?.action);
    if (!proposal.exists || data?.tenantId !== context.tenantId || data.createdBy !== context.uid) throw new ApiError(404, "Proposal not found.");
    if (!organisation.exists || organisation.get("tenantId") !== context.tenantId || !isActiveTenant(organisation.get("status")) ||
        !member.exists || member.get("tenantId") !== context.tenantId || member.get("userId") !== context.uid ||
        !["owner", "administrator"].includes(member.get("role"))) throw new ApiError(403, "Organisation access is no longer available.");
    if (data.state !== "pending" || !Number.isSafeInteger(data.expiresAt) || data.expiresAt <= Date.now()) {
      throw new ApiError(409, "Proposal is expired or has already been processed.");
    }
    if (!parsed.success) throw new Error("Invalid proposal record.");
    let expectedTarget: z.infer<typeof targetSchema> | undefined;
    if (parsed.data.action === "role" || parsed.data.action === "remove") {
      const target = targetSchema.safeParse(data.target);
      if (!target.success) throw new Error("Invalid proposal target.");
      const current = await tx.get(tenant.collection("members").doc(parsed.data.userId));
      const currentEmail = typeof current.get("email") === "string" ? current.get("email") : null;
      if (!current.exists || current.get("tenantId") !== context.tenantId || current.get("userId") !== parsed.data.userId ||
          current.get("role") !== target.data.role || currentEmail !== target.data.email) {
        throw new ApiError(409, "Member changed since the proposal was created; request a new proposal.");
      }
      expectedTarget = target.data;
    }
    tx.update(ref, { state: "executing", approvedAt: Date.now() });
    return { action: parsed.data, expectedTarget };
  });
  try {
    let invitationToken: string | undefined;
    if (proposal.action.action === "invite") invitationToken = await createInvitation(context, proposal.action.invitation);
    else if (proposal.action.action === "role" || proposal.action.action === "remove") await changeMembership(context, proposal.action, proposal.expectedTarget);
    else throw new Error("Unsupported proposal action.");
    await ref.update({ state: "completed", completedAt: Date.now() });
    return { invitationToken };
  } catch (error) {
    console.error("[MCP approval] execution failed", error instanceof Error ? error.name : "UnknownError");
    throw new ApiError(500, "The action could not be confirmed. Check the organisation before retrying.");
  }
}
