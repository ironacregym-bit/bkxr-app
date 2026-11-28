import { createHash, randomBytes, timingSafeEqual } from "crypto";
import type { NextApiRequest } from "next";
import { adminDb, ApiError } from "./server-auth";
import { ENAIBLE_TENANTS_COLLECTION, isActiveTenant } from "./collections";
import { documentIdSchema } from "./agent-schemas";

export function createKnowledgeKey(tenantId: string) {
  const keyId = randomBytes(9).toString("hex");
  const secret = randomBytes(32).toString("base64url");
  return {
    keyId,
    token: `erk_${Buffer.from(tenantId).toString("base64url")}.${keyId}.${secret}`,
    secretHash: createHash("sha256").update(secret).digest("hex"),
  };
}

export function parseKnowledgeKey(token: string) {
  const match = /^erk_([A-Za-z0-9_-]+)\.([a-f0-9]{18})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!match) return null;
  const tenantId = Buffer.from(match[1], "base64url").toString("utf8");
  if (!documentIdSchema.safeParse(tenantId).success || Buffer.from(tenantId).toString("base64url") !== match[1]) return null;
  return { tenantId, keyId: match[2], secret: match[3] };
}

export async function requireKnowledgeKey(req: NextApiRequest) {
  const match = /^Bearer (.+)$/i.exec(req.headers.authorization || "");
  const parsed = match ? parseKnowledgeKey(match[1]) : null;
  if (!parsed) throw new ApiError(401, "A valid knowledge read key is required");
  const tenantRef = adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(parsed.tenantId);
  const [tenant, key] = await Promise.all([
    tenantRef.get(),
    tenantRef.collection("enaible_knowledge_keys").doc(parsed.keyId).get(),
  ]);
  const record = key.data();
  if (!tenant.exists || tenant.get("tenantId") !== parsed.tenantId || !isActiveTenant(tenant.get("status")) ||
      !key.exists || !record || record.tenantId !== parsed.tenantId || record.keyId !== parsed.keyId ||
      record.scope !== "knowledge:read" || record.revokedAt || typeof record.secretHash !== "string" ||
      !/^[a-f0-9]{64}$/.test(record.secretHash)) {
    throw new ApiError(401, "A valid knowledge read key is required");
  }
  const actual = createHash("sha256").update(parsed.secret).digest();
  if (!timingSafeEqual(actual, Buffer.from(record.secretHash, "hex"))) throw new ApiError(401, "A valid knowledge read key is required");
  return { tenantId: parsed.tenantId };
}
