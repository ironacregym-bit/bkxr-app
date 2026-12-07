import { NextApiRequest, NextApiResponse } from "next";
import firestore from "../../lib/firestoreClient"; // Google Cloud Firestore client
import { getServerSession } from "next-auth";
import { authOptions } from "./auth/[...nextauth]";
import { z } from "zod";
import { COMMUNITY_TENANT_ID } from "../../lib/community-membership";
import { londonDay } from "../../lib/reward-score";

const requestSchema = z.object({
  email: z.string().email(),
  workoutId: z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/),
  duration: z.coerce.number().finite().min(0).optional().default(0),
  calories: z.coerce.number().finite().min(0).optional().default(0),
  rating: z.coerce.number().finite().min(0).optional().default(0),
  setsCompleted: z.coerce.number().int().min(0).optional().default(0),
  weightCompletedWith: z.coerce.number().finite().min(0).optional().default(0),
}).strict();

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).end();
  }

  const session = await getServerSession(req, res, authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return res.status(401).json({ error: "Unauthorized" });
  const parsed = requestSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid workout completion" });
  if (parsed.data.email.trim().toLowerCase() !== email) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const { workoutId, duration, calories, rating, setsCompleted, weightCompletedWith } = parsed.data;

  try {
    // Composite ID for uniqueness: user_email + workout_id
    const id = `${email}_${workoutId}_${londonDay(new Date())}`;
    const completedDate = new Date(); // Firestore will store as timestamp

    // Add document to workoutCompletions collection
    await firestore.collection("workoutCompletions").doc(id).set({
      tenantId: COMMUNITY_TENANT_ID,
      id: id,
      user_email: email,
      workout_id: workoutId,
      completed_date: completedDate,
      duration,
      calories_burned: calories,
      rating,
      sets_completed: setsCompleted,
      weight_completed_with: weightCompletedWith
    });

    return res.json({ ok: true, id });
  } catch (err: any) {
    console.error("Firestore write failed:", err.message);
    return res.status(500).json({ error: "Failed to log workout completion" });
  }
}
