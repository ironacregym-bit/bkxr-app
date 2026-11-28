import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import { ENAIBLE_TENANTS_COLLECTION, isActiveTenant } from "@/lib/collections";
import { createOrganizationSchema, tenantRoleSchema } from "@/lib/schemas";
import { adminDb, ApiError, clearTenantCookieHeader, requireRole, requireTenantContext, sendApiError } from "@/lib/server-auth";

const archiveSchema = z.object({ confirm: z.literal("archive") }).strict();

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "PATCH" && req.method !== "DELETE") {
    res.setHeader("Allow", "PATCH, DELETE");
    return res.status(405).json({ error: "Method not allowed" });
  }
  try {
    const context = await requireTenantContext(req, res);
    requireRole(context, req.method === "DELETE" ? ["owner"] : ["owner", "administrator"]);
    if (!req.headers["content-type"]?.toLowerCase().startsWith("application/json")) {
      return res.status(415).json({ error: "Content-Type must be application/json" });
    }
    const rename = req.method === "PATCH" ? createOrganizationSchema.safeParse(req.body) : null;
    const archive = req.method === "DELETE" ? archiveSchema.safeParse(req.body) : null;
    if ((rename && !rename.success) || (archive && !archive.success)) {
      return res.status(400).json({ error: "Invalid organisation request" });
    }
    const tenant = adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(context.tenantId);
    await adminDb.runTransaction(async (transaction) => {
      const [tenantSnapshot, membershipSnapshot] = await Promise.all([
        transaction.get(tenant),
        transaction.get(tenant.collection("members").doc(context.uid)),
      ]);
      const membership = membershipSnapshot.data();
      const role = tenantRoleSchema.safeParse(membership?.role);
      if (!tenantSnapshot.exists || tenantSnapshot.get("tenantId") !== context.tenantId ||
          !isActiveTenant(tenantSnapshot.get("status")) || !membershipSnapshot.exists ||
          membership?.tenantId !== context.tenantId || membership?.userId !== context.uid ||
          !role.success || !(req.method === "DELETE" ? ["owner"] : ["owner", "administrator"]).includes(role.data)) {
        throw new ApiError(403, "Organisation access is no longer available");
      }
      if (archive?.success) {
        const subscriptions = await transaction.get(tenant.collection("subscriptions").limit(1));
        if (!subscriptions.empty) throw new ApiError(409, "Resolve all subscription records before archiving this organisation");
        const agentSubscriptions = await transaction.get(tenant.collection("enaible_agent_subscriptions").limit(1));
        if (!agentSubscriptions.empty) throw new ApiError(409, "Resolve all subscription records before archiving this organisation");
        transaction.update(tenant, { status: "archived", archivedAt: new Date().toISOString(), archivedBy: context.uid });
      } else if (rename?.success) {
        transaction.update(tenant, { name: rename.data.name, updatedAt: new Date().toISOString(), updatedBy: context.uid });
      }
    });
    if (archive?.success) res.setHeader("Set-Cookie", clearTenantCookieHeader());
    return res.status(200).json({ ok: true });
  } catch (error) {
    return sendApiError(res, error, "Could not update organisation");
  }
}
