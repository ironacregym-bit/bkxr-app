import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import { ENAIBLE_TENANTS_COLLECTION } from "@/lib/collections";
import { createKnowledgeKey } from "@/lib/knowledge-mcp-key";
import { adminDb, ApiError, requireRole, requireTenantContext, sendApiError } from "@/lib/server-auth";

const nameSchema = z.object({ name: z.string().trim().min(2).max(60) }).strict();
const keySchema = z.object({ keyId: z.string().regex(/^[a-f0-9]{18}$/) }).strict();

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const context = await requireTenantContext(req, res);
    requireRole(context, ["platform_admin", "owner", "administrator"]);
    const keys = adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(context.tenantId).collection("enaible_knowledge_keys");
    if (req.method === "GET") {
      const snapshot = await keys.get();
      return res.status(200).json({ keys: snapshot.docs.map((doc) => {
        const record = doc.data();
        if (record.tenantId !== context.tenantId || record.keyId !== doc.id || record.scope !== "knowledge:read" || typeof record.name !== "string" || typeof record.createdAt !== "string") throw new Error("Invalid knowledge key record");
        return { keyId: doc.id, name: record.name, createdAt: record.createdAt, revokedAt: record.revokedAt || null };
      }) });
    }
    if (req.method !== "POST" && req.method !== "DELETE") {
      res.setHeader("Allow", "GET, POST, DELETE");
      return res.status(405).json({ error: "Method not allowed" });
    }
    if (!req.headers["content-type"]?.toLowerCase().startsWith("application/json")) return res.status(415).json({ error: "Content-Type must be application/json" });
    if (req.method === "POST") {
      const parsed = nameSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Enter a key name between 2 and 60 characters." });
      const generated = createKnowledgeKey(context.tenantId);
      await keys.doc(generated.keyId).create({
        tenantId: context.tenantId, keyId: generated.keyId, secretHash: generated.secretHash,
        scope: "knowledge:read", name: parsed.data.name, createdBy: context.uid, createdAt: new Date().toISOString(),
      });
      return res.status(201).json({ apiKey: generated.token });
    }
    const parsed = keySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid key ID." });
    const keyRef = keys.doc(parsed.data.keyId);
    await adminDb.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(keyRef);
      if (!snapshot.exists || snapshot.get("tenantId") !== context.tenantId || snapshot.get("keyId") !== parsed.data.keyId || snapshot.get("scope") !== "knowledge:read") throw new ApiError(404, "Knowledge key not found");
      transaction.update(keyRef, { revokedAt: new Date().toISOString(), revokedBy: context.uid });
    });
    return res.status(200).json({ ok: true });
  } catch (error) {
    return sendApiError(res, error, "Could not manage knowledge keys");
  }
}
