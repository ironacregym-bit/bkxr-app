import type { NextApiRequest, NextApiResponse } from "next";
import { adminDb, ApiError, requireRole, requireTenantContext, sendApiError } from "@/lib/server-auth";
import { exerciseImportSchema } from "@/lib/workout-schemas";
import { exercisesRef } from "@/lib/workout-store";
import { ENAIBLE_TENANTS_COLLECTION } from "@/lib/collections";
import { requireAgentSubscription } from "@/lib/agent-subscription";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  try {
    const context = await requireTenantContext(req, res);
    requireRole(context, ["platform_admin", "owner", "administrator"]);
    if (!req.headers["content-type"]?.toLowerCase().startsWith("application/json")) {
      return res.status(415).json({ error: "Content-Type must be application/json" });
    }
    const parsed = exerciseImportSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid exercise import." });
    await requireAgentSubscription(context.tenantId, "workout-builder");
    const counter = adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(context.tenantId).collection("enaible_workout_settings").doc("catalogue");
    const refs = parsed.data.exercises.map(() => exercisesRef(context.tenantId).doc());
    const createdAt = new Date().toISOString();
    await adminDb.runTransaction(async (transaction) => {
      const current = await transaction.get(counter);
      const count = current.exists ? current.get("count") : 0;
      if ((current.exists && current.get("tenantId") !== context.tenantId) || !Number.isInteger(count) || count < 0) {
        throw new Error("Invalid exercise catalogue counter");
      }
      if (count + refs.length > 100) throw new ApiError(409, "Exercise catalogue is limited to 100 exercises.");
      transaction.set(counter, { tenantId: context.tenantId, count: count + refs.length });
      refs.forEach((ref, index) => transaction.create(ref, {
        ...parsed.data.exercises[index], tenantId: context.tenantId, createdBy: context.uid, createdAt,
      }));
    });
    return res.status(201).json({ imported: refs.length });
  } catch (error) {
    return sendApiError(res, error, "Could not import exercises");
  }
}
