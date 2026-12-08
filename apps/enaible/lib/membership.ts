import { createHash, randomBytes } from "crypto";
import { z } from "zod";
import { adminDb, ApiError, type TenantContext } from "./server-auth";
import { ENAIBLE_TENANTS_COLLECTION, isActiveTenant } from "./collections";
import { documentIdSchema } from "./agent-schemas";

export const assignableRoleSchema = z.enum(["administrator", "operator", "approver", "read_only"]);
export const inviteSchema = z.object({
  email: z.string().trim().email().max(254).transform((email) => email.toLowerCase()),
  role: assignableRoleSchema,
}).strict();
export const membershipActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("invite"), invitation: inviteSchema }).strict(),
  z.object({ action: z.literal("role"), userId: documentIdSchema, role: assignableRoleSchema }).strict(),
  z.object({ action: z.literal("remove"), userId: documentIdSchema }).strict(),
  z.object({ action: z.literal("revoke"), invitationId: z.string().regex(/^[a-f0-9]{64}$/) }).strict(),
]);
export const acceptInvitationSchema = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict();
const storedInvitationSchema = z.object({
  tenantId: documentIdSchema, email: z.string().email().max(254), role: assignableRoleSchema,
  createdBy: documentIdSchema, createdAt: z.string().datetime(), expiresAt: z.string().datetime(),
}).strict();

const index = () => adminDb.collection("enaible_invitation_index");
const tenantRef = (id: string) => adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(id);
const inviteRef = (id: string, hash: string) => tenantRef(id).collection("enaible_member_invitations").doc(hash);
const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

function verifyManager(tenant: FirebaseFirestore.DocumentSnapshot, member: FirebaseFirestore.DocumentSnapshot, context: TenantContext) {
  if (!tenant.exists || tenant.get("tenantId") !== context.tenantId || !isActiveTenant(tenant.get("status")) ||
      !member.exists || member.get("tenantId") !== context.tenantId || member.get("userId") !== context.uid ||
      !["owner", "administrator"].includes(member.get("role"))) throw new ApiError(403, "Organisation management access is no longer available.");
}

export async function listMemberships(context: TenantContext) {
  const tenant = tenantRef(context.tenantId);
  const [members, invitations] = await Promise.all([
    tenant.collection("members").where("tenantId", "==", context.tenantId).limit(101).get(),
    tenant.collection("enaible_member_invitations").where("tenantId", "==", context.tenantId).limit(101).get(),
  ]);
  if (members.size > 100 || invitations.size > 100) throw new ApiError(409, "Too many members or invitations to display.");
  return {
    members: members.docs.map((doc) => {
      const data = doc.data();
      if (data.tenantId !== context.tenantId || data.userId !== doc.id ||
          !z.enum(["owner", "administrator", "operator", "approver", "read_only", "platform_admin"]).safeParse(data.role).success) throw new Error("Invalid member record.");
      return { userId: doc.id, role: data.role, email: typeof data.email === "string" ? data.email : null };
    }),
    invitations: invitations.docs.map((doc) => {
      const parsed = storedInvitationSchema.safeParse(doc.data());
      if (!parsed.success || parsed.data.tenantId !== context.tenantId || !/^[a-f0-9]{64}$/.test(doc.id)) throw new Error("Invalid invitation.");
      return { id: doc.id, email: parsed.data.email, role: parsed.data.role, expiresAt: parsed.data.expiresAt };
    }),
  };
}

export async function createInvitation(context: TenantContext, input: z.infer<typeof inviteSchema>) {
  const token = randomBytes(32).toString("base64url");
  const hash = tokenHash(token);
  const now = new Date();
  const data = { tenantId: context.tenantId, ...input, createdBy: context.uid, createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + 7 * 86400000).toISOString() };
  const tenant = tenantRef(context.tenantId);
  const quota = tenant.collection("enaible_member_settings").doc(`invite-${now.toISOString().slice(0, 10)}`);
  await adminDb.runTransaction(async (tx) => {
    const [organization, manager, usage, pending] = await Promise.all([
      tx.get(tenant), tx.get(tenant.collection("members").doc(context.uid)), tx.get(quota),
      tx.get(tenant.collection("enaible_member_invitations").where("tenantId", "==", context.tenantId).limit(100)),
    ]);
    verifyManager(organization, manager, context);
    const count = usage.exists ? usage.get("count") : 0;
    if ((usage.exists && usage.get("tenantId") !== context.tenantId) || !Number.isInteger(count) || count < 0) throw new Error("Invalid invitation quota.");
    if (count >= 50) throw new ApiError(429, "Daily invitation limit reached.");
    if (pending.size >= 100) throw new ApiError(409, "Revoke pending or expired invitations before creating more.");
    tx.set(quota, { tenantId: context.tenantId, count: count + 1 });
    tx.create(inviteRef(context.tenantId, hash), data);
    tx.create(index().doc(hash), { tenantId: context.tenantId });
    tx.create(tenant.collection("enaible_member_audit").doc(), {
      tenantId: context.tenantId, actorId: context.uid, action: "invited",
      invitationId: hash, createdAt: now.toISOString(),
    });
  });
  return token;
}

export async function changeMembership(
  context: TenantContext,
  action: Exclude<z.infer<typeof membershipActionSchema>, { action: "invite" }>,
  expectedTarget?: { email: string | null; role: string },
) {
  const tenant = tenantRef(context.tenantId);
  await adminDb.runTransaction(async (tx) => {
    const target = action.action === "revoke" ? inviteRef(context.tenantId, action.invitationId) : tenant.collection("members").doc(action.userId);
    const [organization, manager, current] = await Promise.all([tx.get(tenant), tx.get(tenant.collection("members").doc(context.uid)), tx.get(target)]);
    verifyManager(organization, manager, context);
    if (!current.exists || current.get("tenantId") !== context.tenantId) throw new ApiError(404, "Member or invitation not found.");
    if (expectedTarget && (action.action === "revoke" ||
        (typeof current.get("email") === "string" ? current.get("email") : null) !== expectedTarget.email ||
        current.get("role") !== expectedTarget.role)) {
      throw new ApiError(409, "Member changed since the proposal was created; request a new proposal.");
    }
    if (action.action === "revoke") {
      const lookup = await tx.get(index().doc(action.invitationId));
      if (!lookup.exists || lookup.get("tenantId") !== context.tenantId) throw new Error("Invalid invitation index.");
      tx.delete(target);
      tx.delete(index().doc(action.invitationId));
    } else {
      if (current.get("userId") !== action.userId) throw new Error("Invalid member record.");
      if (action.userId === context.uid || action.userId === organization.get("createdBy") ||
          current.get("role") === "owner" || current.get("role") === "platform_admin") throw new ApiError(403, "This membership cannot be changed here.");
      if (!assignableRoleSchema.safeParse(current.get("role")).success) throw new Error("Invalid member role.");
      if (action.action === "remove") tx.delete(target);
      else tx.update(target, { role: action.role, updatedAt: new Date().toISOString(), updatedBy: context.uid });
    }
    tx.create(tenant.collection("enaible_member_audit").doc(), {
      tenantId: context.tenantId, actorId: context.uid, action: action.action, createdAt: new Date().toISOString(),
      ...(action.action === "revoke" ? { invitationId: action.invitationId } : { userId: action.userId }),
    });
  });
}

export async function acceptInvitation(token: string, user: { uid: string; email: string }) {
  const hash = tokenHash(token);
  const indexRef = index().doc(hash);
  const lookup = await indexRef.get();
  const parsedTenant = documentIdSchema.safeParse(lookup.get("tenantId"));
  if (!lookup.exists || !parsedTenant.success) throw new ApiError(404, "Invitation not found or no longer valid.");
  const tenantId = parsedTenant.data;
  const tenant = tenantRef(tenantId);
  const invitation = inviteRef(tenantId, hash);
  const member = tenant.collection("members").doc(user.uid);
  await adminDb.runTransaction(async (tx) => {
    const [lookupNow, organization, invite, existing, members] = await Promise.all([
      tx.get(indexRef), tx.get(tenant), tx.get(invitation), tx.get(member),
      tx.get(tenant.collection("members").where("tenantId", "==", tenantId).limit(100)),
    ]);
    const parsed = storedInvitationSchema.safeParse(invite.data());
    if (!lookupNow.exists || lookupNow.get("tenantId") !== tenantId || !organization.exists || organization.get("tenantId") !== tenantId ||
        !isActiveTenant(organization.get("status")) || !invite.exists || !parsed.success || parsed.data.tenantId !== tenantId ||
        parsed.data.email !== user.email || Date.parse(parsed.data.expiresAt) <= Date.now()) {
      throw new ApiError(403, "Invitation is expired, revoked or does not match your Google account.");
    }
    const inviter = await tx.get(tenant.collection("members").doc(parsed.data.createdBy));
    if (!inviter.exists || inviter.get("tenantId") !== tenantId || inviter.get("userId") !== parsed.data.createdBy ||
        !["owner", "administrator"].includes(inviter.get("role"))) throw new ApiError(403, "The inviter no longer has permission to invite members.");
    if (existing.exists) throw new ApiError(409, "You are already a member of this organisation.");
    if (members.size >= 100) throw new ApiError(409, "Organisation member limit reached.");
    tx.create(member, { tenantId, userId: user.uid, email: user.email, role: parsed.data.role, createdAt: new Date().toISOString(), invitedBy: parsed.data.createdBy });
    tx.delete(invitation);
    tx.delete(indexRef);
    tx.create(tenant.collection("enaible_member_audit").doc(), { tenantId, actorId: user.uid, action: "joined", createdAt: new Date().toISOString() });
  });
}
