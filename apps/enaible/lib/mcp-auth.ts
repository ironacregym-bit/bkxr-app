// Authenticate short-lived local MCP connections and recheck organisation access.
import { createHash, randomBytes } from "crypto";
import { adminDb, ApiError, type TenantContext } from "./server-auth";
import { ENAIBLE_TENANTS_COLLECTION, isActiveTenant } from "./collections";

const connections = () => adminDb.collection("enaible_mcp_connections");
const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

export async function createMcpConnection(context: TenantContext, options: { workflowMaxRead: boolean } = { workflowMaxRead: false }) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = Date.now() + 15 * 60 * 1000;
  const tenant = adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(context.tenantId);
  await adminDb.runTransaction(async (tx) => {
    const [organisation, member] = await Promise.all([tx.get(tenant), tx.get(tenant.collection("members").doc(context.uid))]);
    if (!organisation.exists || organisation.get("tenantId") !== context.tenantId ||
        !isActiveTenant(organisation.get("status")) || !member.exists ||
        member.get("tenantId") !== context.tenantId || member.get("userId") !== context.uid ||
        !["owner", "administrator"].includes(member.get("role"))) throw new ApiError(403, "Organisation access is no longer available.");
    tx.create(connections().doc(tokenHash(token)), { tenantId: context.tenantId, userId: context.uid, expiresAt, workflowMaxRead: options.workflowMaxRead });
  });
  return { token, expiresAt };
}

export async function requireMcpContext(authorization: string | undefined): Promise<TenantContext & { workflowMaxRead: boolean }> {
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization || "");
  if (!match) throw new ApiError(401, "MCP connection required.");
  const connection = await connections().doc(tokenHash(match[1])).get();
  const data = connection.data();
  if (!connection.exists || typeof data?.tenantId !== "string" ||
      typeof data.userId !== "string" || !Number.isSafeInteger(data.expiresAt) ||
      data.expiresAt <= Date.now()) throw new ApiError(401, "MCP connection expired or invalid.");
  const tenant = adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(data.tenantId);
  const [organisation, member] = await Promise.all([tenant.get(), tenant.collection("members").doc(data.userId).get()]);
  if (!organisation.exists || organisation.get("tenantId") !== data.tenantId ||
      !isActiveTenant(organisation.get("status")) || !member.exists ||
      member.get("tenantId") !== data.tenantId || member.get("userId") !== data.userId ||
      !["owner", "administrator"].includes(member.get("role"))) {
    throw new ApiError(403, "Organisation access is no longer available.");
  }
  return {
    uid: data.userId, tenantId: data.tenantId, tenantName: String(organisation.get("name") || "Organisation"),
    role: member.get("role"), email: null, name: null, workflowMaxRead: data.workflowMaxRead === true,
  };
}
