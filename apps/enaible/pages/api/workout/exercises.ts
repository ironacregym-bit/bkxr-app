import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import { adminDb, ApiError, requireRole, requireTenantContext, sendApiError } from "@/lib/server-auth";
import { documentIdSchema } from "@/lib/agent-schemas";
import { exerciseInputSchema } from "@/lib/workout-schemas";
import { exercisesRef, listExercises } from "@/lib/workout-store";
import { ENAIBLE_TENANTS_COLLECTION } from "@/lib/collections";
import { requireAgentSubscription } from "@/lib/agent-subscription";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const context = await requireTenantContext(req, res);
    requireRole(context, ["platform_admin", "owner", "administrator"]);
    if (req.method === "GET") return res.status(200).json({ exercises: await listExercises(context.tenantId) });
    if (req.method !== "POST" && req.method !== "DELETE") {
      res.setHeader("Allow", "GET, POST, DELETE");
      return res.status(405).json({ error: "Method not allowed" });
    }
    if (!req.headers["content-type"]?.toLowerCase().startsWith("application/json")) {
      return res.status(415).json({ error: "Content-Type must be application/json" });
    }
    await requireAgentSubscription(context.tenantId, "workout-builder");
    if (req.method === "DELETE") {
      const parsed = z.object({ id: documentIdSchema }).strict().safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Invalid exercise ID" });
      const exercise = exercisesRef(context.tenantId).doc(parsed.data.id);
      const counter = adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(context.tenantId).collection("enaible_workout_settings").doc("catalogue");
      await adminDb.runTransaction(async (transaction) => {
        const [item, current] = await Promise.all([transaction.get(exercise), transaction.get(counter)]);
        if (!item.exists || item.get("tenantId") !== context.tenantId) throw new ApiError(404, "Exercise not found");
        const count = current.get("count");
        if (!current.exists || current.get("tenantId") !== context.tenantId || !Number.isInteger(count) || count < 1) throw new Error("Invalid exercise catalogue counter");
        transaction.delete(exercise);
        transaction.update(counter, { count: count - 1 });
      });
      return res.status(200).json({ ok: true });
    }
    const parsed = exerciseInputSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Enter a valid exercise and equipment." });
    const exercise = exercisesRef(context.tenantId).doc();
    const counter = adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(context.tenantId).collection("enaible_workout_settings").doc("catalogue");
    await adminDb.runTransaction(async (transaction) => {
      const current = await transaction.get(counter);
      const count = current.exists ? current.get("count") : 0;
      if ((current.exists && current.get("tenantId") !== context.tenantId) || !Number.isInteger(count) || count < 0) {
        throw new Error("Invalid exercise catalogue counter");
      }
      if (count >= 100) throw new ApiError(409, "Exercise catalogue is limited to 100 exercises.");
      transaction.set(counter, { tenantId: context.tenantId, count: count + 1 });
      transaction.create(exercise, {
        ...parsed.data, tenantId: context.tenantId, createdBy: context.uid, createdAt: new Date().toISOString(),
      });
    });
    return res.status(201).json({ id: exercise.id });
  } catch (error) {
    return sendApiError(res, error, "Could not manage exercises");
  }
}
