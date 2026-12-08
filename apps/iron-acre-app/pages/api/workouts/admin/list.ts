import type { NextApiRequest, NextApiResponse } from "next";
import firestore from "../../../../lib/firestoreClient";
import { requireTenantContext } from "../../../../lib/tenant-context";
import { z } from "zod";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const actor = await requireTenantContext(req, res);
  if (!actor) return;
  if (!actor.admin) return res.status(403).json({ error: "Administrator access required" });
  if (!z.object({}).strict().safeParse(req.query).success) return res.status(400).json({ error: "Invalid request" });

  try {
    const snap = await firestore
      .collection("workouts")
      .where("tenantId", "==", actor.tenantId)
      .where("workout_type", "==", "gym_custom")
      .orderBy("created_at", "desc")
      .get();

    const workouts = snap.docs.map((d) => ({
      workout_id: d.id,
      workout_name: d.get("workout_name"),
    }));

    return res.status(200).json({ workouts });
  } catch (e: any) {
    console.error("[workouts/admin/list] error:", e?.message || e);
    return res.status(500).json({ error: "Failed to load workouts" });
  }
}
``
