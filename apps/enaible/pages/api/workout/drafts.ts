import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import { adminDb, ApiError, requireRole, requireTenantContext, sendApiError } from "@/lib/server-auth";
import { documentIdSchema } from "@/lib/agent-schemas";
import { unknownExerciseIds, workoutOutputSchema } from "@/lib/workout-schemas";
import { draftsRef, exercisesRef, listExercises } from "@/lib/workout-store";
import { ENAIBLE_TENANTS_COLLECTION } from "@/lib/collections";
import { requireAgentSubscription } from "@/lib/agent-subscription";

const approveSchema = z.object({ draftId: documentIdSchema }).strict();
const AGENT_ID = "workout-builder";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const context = await requireTenantContext(req, res);
    if (req.method === "GET") {
      requireRole(context, ["platform_admin", "owner", "administrator", "operator", "approver"]);
      const [snapshot, exercises] = await Promise.all([
        draftsRef(context.tenantId).where("tenantId", "==", context.tenantId).limit(100).get(),
        listExercises(context.tenantId),
      ]);
      const drafts = snapshot.docs.map((doc) => {
        const data = doc.data();
        const workout = workoutOutputSchema.safeParse(data.workout);
        if (data.tenantId !== context.tenantId || data.agentId !== AGENT_ID || !workout.success || !["draft", "published"].includes(data.status)) throw new Error("Invalid workout draft");
        return { id: doc.id, status: data.status, workout: workout.data, createdAt: data.createdAt };
      });
      drafts.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      return res.status(200).json({ drafts, exercises });
    }
    if (req.method !== "POST") {
      res.setHeader("Allow", "GET, POST");
      return res.status(405).json({ error: "Method not allowed" });
    }
    requireRole(context, ["platform_admin", "owner", "administrator", "approver"]);
    if (!req.headers["content-type"]?.toLowerCase().startsWith("application/json")) return res.status(415).json({ error: "Content-Type must be application/json" });
    const parsed = approveSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid draft ID" });
    await requireAgentSubscription(context.tenantId, AGENT_ID);
    const draft = draftsRef(context.tenantId).doc(parsed.data.draftId);
    const published = adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(context.tenantId).collection("enaible_published_workouts").doc(parsed.data.draftId);
    await adminDb.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(draft);
      const data = snapshot.data();
      if (!snapshot.exists || data?.tenantId !== context.tenantId || data?.agentId !== AGENT_ID) throw new ApiError(404, "Draft not found");
      if (data.status !== "draft") throw new ApiError(409, "Draft has already been published");
      const workout = workoutOutputSchema.safeParse(data.workout);
      if (!workout.success) throw new Error("Invalid saved workout");
      const ids = [...new Set([workout.data.warmup, workout.data.strength, workout.data.conditioning, workout.data.core, workout.data.cooldown].flat().map((item) => item.exerciseId))];
      const snapshots = await Promise.all(ids.map((id) => transaction.get(exercisesRef(context.tenantId).doc(id))));
      const exercises = snapshots.map((item) => {
        const record = item.data();
        if (!item.exists || record?.tenantId !== context.tenantId || typeof record.name !== "string" || typeof record.equipment !== "string") throw new ApiError(409, "An exercise is no longer available");
        return { id: item.id, name: record.name, equipment: record.equipment };
      });
      if (unknownExerciseIds(workout.data, exercises).length) throw new ApiError(409, "An exercise is no longer available");
      const now = new Date().toISOString();
      transaction.create(published, { tenantId: context.tenantId, agentId: AGENT_ID, draftId: draft.id, workout: workout.data, exercises, approvedBy: context.uid, publishedAt: now });
      transaction.update(draft, { status: "published", approvedBy: context.uid, publishedAt: now });
    });
    return res.status(200).json({ status: "published" });
  } catch (error) {
    return sendApiError(res, error, "Could not manage workout drafts");
  }
}
