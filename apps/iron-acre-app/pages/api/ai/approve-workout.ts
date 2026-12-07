import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import firestore from "../../../lib/firestoreClient";
import { requireTrustedAdmin } from "../../../lib/require-trusted-admin";
import { agentWorkoutSchema } from "../../../lib/agent-workout-schema";

const requestSchema = z.object({
  draftId: z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/),
}).strict();
const draftSchema = z.object({
  status: z.literal("draft"),
  approved: z.literal(false),
  workout: agentWorkoutSchema,
  classType: z.string().max(200),
  classSize: z.number().int().min(1).max(500),
  duration: z.number().int().min(1).max(600),
  format: z.string().max(1000),
  focus: z.string().max(1000),
  agentName: z.string().max(200),
}).passthrough();

class DraftError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!await requireTrustedAdmin(req, res)) return;
  const parsed = requestSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid draft ID" });

  try {
    const draftRef = firestore.collection("ai_workout_drafts").doc(parsed.data.draftId);
    const workoutRef = firestore.collection("class_workouts").doc();
    await firestore.runTransaction(async (tx) => {
      const snapshot = await tx.get(draftRef);
      if (!snapshot.exists) throw new DraftError(404, "Draft not found");
      const data = snapshot.data();
      if (data?.status !== "draft" || data.approved !== false) {
        throw new DraftError(409, "Draft has already been published or is unavailable");
      }
      const draft = draftSchema.safeParse(data);
      if (!draft.success) throw new DraftError(400, "Draft is invalid and cannot be published");
      const now = new Date();
      tx.create(workoutRef, {
        ...draft.data.workout,
        class_type: draft.data.classType,
        class_size: draft.data.classSize,
        duration: draft.data.duration,
        format: draft.data.format,
        focus: draft.data.focus,
        source: "AI Agent",
        agent: draft.data.agentName,
        status: "published",
        published_at: now,
        created_at: now,
      });
      tx.update(draftRef, {
        approved: true,
        status: "published",
        publishedWorkoutId: workoutRef.id,
        published_at: now,
      });
    });
    return res.status(200).json({ success: true, workoutId: workoutRef.id });
  } catch (error) {
    if (error instanceof DraftError) return res.status(error.status).json({ error: error.message });
    console.error("[ai/approve-workout]", error);
    return res.status(500).json({ error: "Failed to approve workout" });
  }
}
