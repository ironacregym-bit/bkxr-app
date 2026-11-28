import { randomUUID } from "crypto";
import type { NextApiRequest, NextApiResponse } from "next";
import { adminDb, ApiError, requireRole, requireTenantContext, sendApiError } from "@/lib/server-auth";
import { executionRef, logAgentEvent, runtimeEventsRef } from "@/lib/agent-logging";
import { searchKnowledgeViaMcp } from "@/lib/knowledge-mcp";
import { workoutRequestSchema } from "@/lib/workout-schemas";
import { generateWorkout } from "@/lib/workout-model";
import { draftsRef, listExercises, listRecentWorkouts } from "@/lib/workout-store";
import { ENAIBLE_TENANTS_COLLECTION } from "@/lib/collections";
import { requireAgentSubscription } from "@/lib/agent-subscription";

const AGENT_ID = "workout-builder";

export const config = { maxDuration: 60 };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  let execution: ReturnType<typeof executionRef> | undefined;
  let tenantId = "";
  let executionId = "";
  let started = false;
  let startTime = 0;
  try {
    const context = await requireTenantContext(req, res);
    requireRole(context, ["platform_admin", "owner", "administrator"]);
    if (!req.headers["content-type"]?.toLowerCase().startsWith("application/json")) return res.status(415).json({ error: "Content-Type must be application/json" });
    const parsed = workoutRequestSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid workout request" });
    await requireAgentSubscription(context.tenantId, AGENT_ID);
    if (!process.env.GEMINI_API_KEY) throw new ApiError(503, "Workout generation is not configured");
    tenantId = context.tenantId;
    const exercises = await listExercises(tenantId);
    if (!exercises.length) throw new ApiError(400, "Add at least one exercise before generating a workout");
    executionId = randomUUID();
    execution = executionRef(tenantId, executionId);
    const usage = adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(tenantId).collection("enaible_agent_usage").doc(`${AGENT_ID}-${new Date().toISOString().slice(0, 10)}`);
    const startedAt = new Date().toISOString();
    startTime = Date.now();
    await adminDb.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(usage);
      const count = snapshot.exists ? snapshot.get("count") : 0;
      if ((snapshot.exists && (snapshot.get("tenantId") !== tenantId || snapshot.get("agentId") !== AGENT_ID)) || !Number.isInteger(count) || count < 0) throw new Error("Invalid agent usage record");
      if (count >= 20) throw new ApiError(429, "Daily workout generation limit reached");
      transaction.set(usage, { tenantId, agentId: AGENT_ID, count: count + 1 });
      transaction.create(execution!, { tenantId, agentId: AGENT_ID, executionId, status: "running", startedAt, createdBy: context.uid });
    });
    started = true;
    await logAgentEvent({ tenantId, agentId: AGENT_ID, executionId, level: "info", step: "started" });
    const [knowledge, recentWorkouts] = await Promise.all([
      searchKnowledgeViaMcp(tenantId, `${parsed.data.classType} ${parsed.data.focus} ${parsed.data.requirements}`.slice(0, 500)),
      listRecentWorkouts(tenantId),
    ]);
    await logAgentEvent({ tenantId, agentId: AGENT_ID, executionId, level: "info", step: "context_loaded" });
    const workout = await generateWorkout(parsed.data, exercises, knowledge, recentWorkouts);
    await logAgentEvent({ tenantId, agentId: AGENT_ID, executionId, level: "info", step: "output_validated" });
    const draft = draftsRef(tenantId).doc();
    const completedAt = new Date().toISOString();
    const batch = adminDb.batch();
    batch.create(draft, { tenantId, agentId: AGENT_ID, executionId, status: "draft", workout, request: parsed.data, createdAt: completedAt, createdBy: context.uid });
    batch.update(execution, { status: "succeeded", completedAt, durationMs: Date.now() - startTime, draftId: draft.id });
    batch.create(runtimeEventsRef(tenantId).doc(), { tenantId, agentId: AGENT_ID, executionId, level: "info", step: "completed", createdAt: completedAt });
    await batch.commit();
    return res.status(201).json({ draftId: draft.id, executionId });
  } catch (error) {
    if (started && execution && tenantId && executionId) {
      try {
        await execution.update({ status: "failed", completedAt: new Date().toISOString(), durationMs: Date.now() - startTime });
        await logAgentEvent({ tenantId, agentId: AGENT_ID, executionId, level: "error", step: "failed" });
      } catch (loggingError) {
        console.error("[EnAIble agent logging]", loggingError);
      }
    }
    return sendApiError(res, error, "Could not generate workout");
  }
}
